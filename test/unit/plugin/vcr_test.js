import { expect } from 'chai'
import sinon from 'sinon'
import fs from 'fs'
import os from 'os'
import path from 'path'

import vcr, { cassettePath, resolveMode } from '../../../lib/plugin/vcr.js'
import Cassette from '../../../lib/helper/network/cassette.js'
import container from '../../../lib/container.js'
import event from '../../../lib/event.js'
import output from '../../../lib/output.js'
import recorder from '../../../lib/recorder.js'
import store from '../../../lib/store.js'

const aTest = (title = 'loads users', suite = 'Users API') => ({ title, parent: { title: suite } })

function detachAll() {
  for (const evt of [event.step.before, event.test.before, event.test.passed, event.test.failed, event.test.after]) {
    event.dispatcher.removeAllListeners(evt)
  }
}

function fakeHelper() {
  const helper = { calls: [] }
  helper._useCassette = (cassette, mode) => helper.calls.push({ cassette, mode })
  return helper
}

async function runTest(test, { fail = false, during } = {}) {
  event.dispatcher.emit(event.test.before, test)
  if (during) during()
  if (fail) event.dispatcher.emit(event.test.failed, test, new Error('boom'))
  else event.dispatcher.emit(event.test.passed, test)
  event.dispatcher.emit(event.test.after, test)
  await recorder.promise()
}

describe('vcr plugin', () => {
  let tmpDir
  let codeceptDirOriginal
  let helper

  beforeEach(() => {
    recorder.reset()
    recorder.start()
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codeceptjs-vcr-'))
    codeceptDirOriginal = store.codeceptDir
    store.codeceptDir = tmpDir
    helper = fakeHelper()
    container.clear({ Browser: helper, FileSystem: { options: {} } })
  })

  afterEach(() => {
    detachAll()
    sinon.restore()
    store.codeceptDir = codeceptDirOriginal
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  describe('published state', () => {
    it('exposes mode and file as store.vcr while a test runs and clears it afterwards', async () => {
      vcr({ match: '**/api/**' })
      let during
      await runTest(aTest(), { during: () => (during = store.vcr) })
      expect(during).to.deep.equal({ mode: 'record', file: cassettePath(aTest(), {}), live: false })
      expect(store.vcr).to.equal(null)
    })

    it('publishes a new object for every test', async () => {
      vcr({ match: '**/api/**' })
      const seen = []
      await runTest(aTest('one'), { during: () => seen.push(store.vcr) })
      await runTest(aTest('one'), { during: () => seen.push(store.vcr) })
      expect(seen[0]).to.not.equal(seen[1])
      expect(seen[1].mode).to.equal('replay')
    })
  })

  describe('websocket', () => {
    const socketsOf = () => helper.calls.filter(call => call.cassette).map(call => call.cassette.sockets?.mode || null)
    const recordSocket = () => helper.calls.at(-1).cassette.recordSocket('wss://app.io/cable')

    it('records sockets only when it is switched on', async () => {
      vcr({ match: '**/api/**', mode: 'record' })
      await runTest(aTest())
      detachAll()
      vcr({ match: '**/api/**', mode: 'record', _args: ['websocket=true'] })
      await runTest(aTest())
      expect(socketsOf()).to.eql([null, 'record'])
    })

    it('replays recorded sockets without the switch, unless it is off', async () => {
      vcr({ match: '**/api/**', websocket: true })
      await runTest(aTest(), { during: recordSocket })
      detachAll()
      vcr({ match: '**/api/**' })
      await runTest(aTest())
      detachAll()
      vcr({ match: '**/api/**', websocket: false })
      await runTest(aTest())
      expect(socketsOf()).to.eql(['record', 'replay', null])
    })

    it('leaves sockets live with liveAfter', async () => {
      vcr({ match: '**/api/**', websocket: true, liveAfter: 'mutation' })
      await runTest(aTest())
      expect(socketsOf()).to.eql([null])
    })
  })

  describe('cassette path', () => {
    it('is <dir>/<suite>/<test>.har resolved against the codecept dir', () => {
      expect(cassettePath(aTest(), { dir: './cassettes' })).to.equal(path.join(tmpDir, 'cassettes', 'Users_API', 'loads_users.har'))
    })

    it('sanitises titles and is deterministic', () => {
      const test = aTest('get /users: <all> | "x"?', 'A/B')
      const first = cassettePath(test, { dir: 'c' })
      expect(first).to.equal(cassettePath(test, { dir: 'c' }))
      expect(path.basename(first)).to.equal('get__users__(all)___x..har')
      expect(path.basename(path.dirname(first))).to.equal('A_B')
    })

    it('keeps separate cassettes for long titles that differ only at the end', () => {
      const row = role => aTest(`user with a given role sees the right menu items on the dashboard | {"email":"anna.schmidt@example.com","role":"${role}"}`)
      const admin = path.basename(cassettePath(row('admin'), {}))
      expect(admin).to.not.equal(path.basename(cassettePath(row('viewer'), {})))
      expect(admin).to.equal(path.basename(cassettePath(row('admin'), {})))
      expect(admin).to.match(/^user_with_a_given_role_.*_[0-9a-f]{8}\.har$/)
      expect(admin).to.have.length(100 + '.har'.length)
    })

    it('keeps separate directories for long suite titles that differ only at the end', () => {
      const suite = 'S'.repeat(100)
      expect(cassettePath(aTest('t', `${suite}1`), {})).to.not.equal(cassettePath(aTest('t', `${suite}2`), {}))
    })

    it('does not change a title of 100 characters', () => {
      const title = 't'.repeat(100)
      expect(path.basename(cassettePath(aTest(title), {}))).to.equal(`${title}.har`)
    })

    it('accepts an absolute dir', () => {
      expect(cassettePath(aTest(), { dir: '/abs/cassettes' })).to.equal(path.join('/abs/cassettes', 'Users_API', 'loads_users.har'))
    })
  })

  describe('mode resolution', () => {
    it('auto records when the cassette does not exist and replays when it does', () => {
      const file = path.join(tmpDir, 'x.har')
      expect(resolveMode('auto', file)).to.equal('record')
      fs.writeFileSync(file, '{"log":{"entries":[]}}')
      expect(resolveMode('auto', file)).to.equal('replay')
      expect(resolveMode('record', file)).to.equal('record')
      expect(resolveMode('replay', path.join(tmpDir, 'missing.har'))).to.equal('replay')
    })

    it('auto records every row of a data table with long titles', async () => {
      vcr({ match: '**/api/**' })
      const title = `user with a given role sees the right menu items on the dashboard | {"email":"anna.schmidt@example.com","role":`
      await runTest(aTest(`${title}"admin"}`))
      await runTest(aTest(`${title}"viewer"}`))
      expect(helper.calls.filter(call => call.cassette).map(call => call.mode)).to.deep.equal(['record', 'record'])
    })

    it('auto records a new test and replays it on the next run', async () => {
      vcr({ match: '**/api/**' })
      await runTest(aTest(), { during: () => helper.calls[0].cassette.record({ method: 'GET', url: 'http://h/api/users' }, { status: 200, headers: {}, body: '[]' }) })
      expect(helper.calls[0].mode).to.equal('record')
      expect(fs.existsSync(path.join(tmpDir, 'cassettes', 'Users_API', 'loads_users.har'))).to.be.true

      await runTest(aTest())
      expect(helper.calls[2].mode).to.equal('replay')
      expect(helper.calls[2].cassette.entries).to.have.length(1)
      expect(helper.calls[2].cassette.find({ method: 'GET', url: 'http://other/api/users' })).to.exist
    })

    it('CLI mode overrides the config', async () => {
      const file = cassettePath(aTest(), { dir: './cassettes' })
      fs.mkdirSync(path.dirname(file), { recursive: true })
      fs.writeFileSync(file, '{"log":{"entries":[]}}')
      vcr({ match: '**/api/**', mode: 'replay', _args: ['mode=record'] })
      await runTest(aTest())
      expect(helper.calls[0].mode).to.equal('record')
    })

    it('replay mode with a missing cassette replays an empty cassette and never records', async () => {
      vcr({ match: '**/api/**', mode: 'replay' })
      await runTest(aTest())
      expect(helper.calls[0].mode).to.equal('replay')
      expect(helper.calls[0].cassette.entries).to.be.empty
      expect(fs.existsSync(path.join(tmpDir, 'cassettes'))).to.be.false
    })

    it('rejects an unknown mode', () => {
      const error = sinon.stub(output, 'error')
      const listeners = event.dispatcher.listenerCount(event.test.before)
      vcr({ match: '**', mode: 'rewind' })
      expect(error.calledOnce).to.be.true
      expect(event.dispatcher.listenerCount(event.test.before)).to.equal(listeners)
    })
  })

  describe('on=fail', () => {
    const request = { method: 'GET', url: 'http://h/api/users' }
    const recordUsers = () => helper.calls.at(-1).cassette.record(request, { status: 200, headers: {}, body: '[]' })
    const failedFile = () => path.join(tmpDir, 'output', 'failed-cassettes', 'Users_API', 'loads_users.har')
    const commonFile = () => path.join(tmpDir, 'cassettes', 'Users_API', 'loads_users.har')
    const used = () => helper.calls.filter(call => call.cassette)
    let outputDirOriginal

    const run = async (config, args, test = aTest(), options = {}) => {
      detachAll()
      vcr({ match: '**/api/**', ...config, _args: args })
      await runTest(test, { during: recordUsers, ...options })
      return used().at(-1)
    }

    beforeEach(() => {
      outputDirOriginal = store.outputDir
      store.outputDir = path.join(tmpDir, 'output')
    })

    afterEach(() => {
      store.outputDir = outputDirOriginal
    })

    it('keeps the cassette of a failed test in the output dir and adds it to artifacts', async () => {
      const test = aTest()
      await run({}, ['on=fail'], test, { fail: true })
      expect(JSON.parse(fs.readFileSync(failedFile(), 'utf8')).log.entries).to.have.length(1)
      expect(fs.existsSync(commonFile())).to.be.false
      expect(test.artifacts.cassette).to.equal(failedFile())
    })

    it('saves nothing when the test passes', async () => {
      await run({}, ['on=fail'])
      expect(fs.existsSync(failedFile())).to.be.false
      expect(fs.existsSync(commonFile())).to.be.false
    })

    it('is not replayed by retries and by runs without on=fail and mode=replay', async () => {
      await run({}, ['on=fail'], aTest(), { fail: true })
      expect((await run({}, ['on=fail'])).mode).to.equal('record')
      const replay = await run({}, ['mode=replay'], aTest(), { during: undefined })
      expect(replay.cassette.entries).to.be.empty
      const auto = await run({}, [])
      expect(auto.mode).to.equal('record')
      expect(auto.cassette.file).to.equal(commonFile())
    })

    it('is replayed with on=fail and mode=replay from the command line', async () => {
      await run({}, ['on=fail'], aTest(), { fail: true })
      const { mode, cassette } = await run({}, ['on=fail', 'mode=replay'], aTest(), { during: undefined })
      expect(mode).to.equal('replay')
      expect(cassette.find(request)).to.exist
      expect(cassette.hint).to.include('vcr:on=fail')
    })

    it('records the whole test whatever mode and liveAfter are configured', async () => {
      await run({}, [])
      const test = { ...aTest(), opts: { vcr: { mode: 'replay', liveAfter: 'mutation' } } }
      const { mode, cassette } = await run({ mode: 'replay' }, ['on=fail'], test, { fail: true })
      expect(mode).to.equal('record')
      expect(cassette.trigger).to.be.null
      expect(cassette.entries).to.have.length(1)
    })

    it('rejects an unknown trigger', () => {
      const error = sinon.stub(output, 'error')
      const listeners = event.dispatcher.listenerCount(event.test.before)
      vcr({ match: '**', on: 'step' })
      expect(error.firstCall.args[0]).to.include('on="step"')
      expect(event.dispatcher.listenerCount(event.test.before)).to.equal(listeners)
    })
  })

  describe('per-test options', () => {
    const withOpts = opts => ({ ...aTest(), opts })

    it('uses no cassette without match', async () => {
      const helper = fakeHelper()
      sinon.stub(container, 'helpers').returns({ helper })
      vcr({})
      await runTest(aTest())
      expect(helper.calls).to.have.length(0)
    })

    it('takes match from the scenario when the config has none', async () => {
      const helper = fakeHelper()
      sinon.stub(container, 'helpers').returns({ helper })
      vcr({})
      await runTest(withOpts({ vcr: { match: '**/api/products' } }))
      expect(helper.calls[0].cassette.matches('http://h/api/products')).to.be.true
      expect(helper.calls[0].cassette.matches('http://h/api/users')).to.be.false
    })

    it('overrides match, mode and liveAfter for one scenario', async () => {
      const helper = fakeHelper()
      sinon.stub(container, 'helpers').returns({ helper })
      vcr({ match: '**/api/**', mode: 'record' })
      let during
      await runTest(withOpts({ vcr: { mode: 'replay', liveAfter: 'POST /api/users' } }), { during: () => (during = store.vcr) })
      const { cassette, mode } = helper.calls[0]
      expect(mode).to.equal('replay')
      expect(during.live).to.be.false
      expect(cassette.passes({ method: 'POST', url: 'http://h/api/users' })).to.be.true
      expect(during.live).to.be.true
    })

    it('skips a scenario with vcr: false', async () => {
      const helper = fakeHelper()
      sinon.stub(container, 'helpers').returns({ helper })
      vcr({ match: '**/api/**' })
      await runTest(withOpts({ vcr: false }))
      expect(helper.calls).to.have.length(0)
      expect(store.vcr).to.not.be.ok
    })

    it('reports an unknown mode of a scenario and uses no cassette', async () => {
      const helper = fakeHelper()
      const error = sinon.stub(output, 'error')
      sinon.stub(container, 'helpers').returns({ helper })
      vcr({ match: '**/api/**' })
      await runTest(withOpts({ vcr: { mode: 'rewind' } }))
      expect(error.firstCall.args[0]).to.include('rewind')
      expect(helper.calls).to.have.length(0)
    })
  })

  it('passes the cassette with match patterns and a re-record hint, then ejects it', async () => {
    vcr({ match: ['**/api/**', /graphql/], dir: 'tapes' })
    await runTest(aTest())
    const [inserted, ejected] = helper.calls
    expect(inserted.cassette).to.be.instanceOf(Cassette)
    expect(inserted.cassette.file).to.equal(path.join(tmpDir, 'tapes', 'Users_API', 'loads_users.har'))
    expect(inserted.cassette.matches('http://h/graphql')).to.be.true
    expect(inserted.cassette.hint).to.include('vcr:mode=record')
    expect(ejected.cassette).to.be.null
  })

  it('does not save the cassette of a failed test', async () => {
    vcr({ match: '**/api/**', mode: 'record' })
    await runTest(aTest(), { fail: true, during: () => helper.calls[0].cassette.record({ method: 'GET', url: 'http://h/api/users' }, { status: 200, headers: {}, body: '[]' }) })
    expect(fs.existsSync(path.join(tmpDir, 'cassettes'))).to.be.false
    expect(helper.calls[1].cassette).to.be.null
  })

  it('overwrites the cassette in record mode', async () => {
    const file = cassettePath(aTest(), { dir: './cassettes' })
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, '{"log":{"entries":[{"stale":true}]}}')
    vcr({ match: '**/api/**', mode: 'record' })
    await runTest(aTest(), { during: () => helper.calls[0].cassette.record({ method: 'GET', url: 'http://h/api/users' }, { status: 201, headers: {}, body: 'new' }) })
    const har = JSON.parse(fs.readFileSync(file, 'utf8'))
    expect(har.log.entries).to.have.length(1)
    expect(har.log.entries[0].response.status).to.equal(201)
  })

  it('skips helpers without _useCassette', async () => {
    const other = fakeHelper()
    container.clear({ FileSystem: { options: {} }, First: helper, Plain: { _before() {} }, Second: other })
    vcr({ match: '**' })
    await runTest(aTest())
    expect(helper.calls).to.have.length(2)
    expect(other.calls).to.have.length(2)
    expect(other.calls[0].cassette).to.equal(helper.calls[0].cassette)
  })

  it('gives the cassette to helpers before their _before hooks run', async () => {
    const order = []
    container.clear({
      Browser: {
        _useCassette: cassette => order.push(cassette ? 'insert' : 'eject'),
        _before: () => order.push('_before'),
      },
    })
    const before = new Map(event.dispatcher.eventNames().map(name => [name, event.dispatcher.listeners(name)]))
    const { default: helpersListener } = await import('../../../lib/listener/helpers.js')
    helpersListener()
    try {
      vcr({ match: '**' })
      await runTest(aTest())
    } finally {
      for (const name of event.dispatcher.eventNames()) {
        const keep = before.get(name) || []
        for (const listener of event.dispatcher.listeners(name)) {
          if (!keep.includes(listener)) event.dispatcher.removeListener(name, listener)
        }
      }
    }
    expect(order.slice(0, 2)).to.deep.equal(['insert', '_before'])
  })
})
