import { expect } from 'chai'
import CDPBrowser from '../../../lib/helper/CDPBrowser.js'
import Cassette from '../../../lib/helper/network/cassette.js'
import CassetteSockets, { SOCKET_OUT } from '../../../lib/helper/network/cassette_sockets.js'

const API = 'http://localhost/api/users'

function createHelper(mode, cassette) {
  const helper = new CDPBrowser({ url: 'http://localhost' })
  const sent = []
  helper.cdp = {
    send: (method, params, sessionId) => {
      sent.push({ method, params, sessionId })
      return Promise.resolve({})
    },
  }
  helper.debugSection = () => {}
  helper._useCassette(cassette, mode)
  return { helper, sent }
}

async function mock(helper, answer) {
  helper.sessionId = 'session'
  helper._trackRequests({ mockFor: () => answer })
  await helper._interceptRequests(true)
}

const request = { requestId: 'r1', request: { method: 'GET', url: API, headers: {} } }

describe('CDPBrowser cassette', () => {
  it('answers a recorded request from the cassette in replay', async () => {
    const cassette = new Cassette('c.har', { match: '**/api/**' })
    cassette.record({ method: 'GET', url: API }, { status: 200, headers: { 'content-type': 'text/plain' }, body: 'hello' })
    const { helper, sent } = createHelper('replay', cassette)

    await helper._onRequestPaused(request, 'session')

    expect(sent).to.have.length(1)
    expect(sent[0].method).to.equal('Fetch.fulfillRequest')
    expect(sent[0].params.responseCode).to.equal(200)
    expect(Buffer.from(sent[0].params.body, 'base64').toString()).to.equal('hello')
    expect(sent[0].sessionId).to.equal('session')
  })

  it('continues the liveAfter request and everything after it in replay', async () => {
    const cassette = new Cassette('c.har', { match: '**/api/**', liveAfter: 'POST /api/users' })
    cassette.record({ method: 'GET', url: API }, { status: 200, headers: {}, body: 'recorded' })
    const { helper, sent } = createHelper('replay', cassette)

    await helper._onRequestPaused(request, 'session')
    await helper._onRequestPaused({ requestId: 'r2', request: { method: 'POST', url: API, headers: {} } }, 'session')
    await helper._onRequestPaused({ requestId: 'r3', request: { method: 'GET', url: API, headers: {} } }, 'session')

    expect(sent.map(s => s.method)).to.eql(['Fetch.fulfillRequest', 'Fetch.continueRequest', 'Fetch.continueRequest'])
  })

  it('records only the requests made before the liveAfter request', async () => {
    const cassette = new Cassette('c.har', { match: '**/api/**', liveAfter: 'POST /api/users' })
    const { helper } = createHelper('record', cassette)
    const response = { responseStatusCode: 200, responseHeaders: [] }

    await helper._onRequestPaused(request, 'session')
    await helper._onRequestPaused({ requestId: 'r2', request: { method: 'POST', url: API, headers: {} } }, 'session')
    await helper._onRequestPaused({ ...request, ...response }, 'session')
    await helper._onRequestPaused({ requestId: 'r2', request: { method: 'POST', url: API, headers: {} }, ...response }, 'session')
    await helper._onRequestPaused({ requestId: 'r3', request: { method: 'GET', url: API, headers: {} } }, 'session')
    await helper._onRequestPaused({ requestId: 'r3', request: { method: 'GET', url: API, headers: {} }, ...response }, 'session')

    expect(cassette.entries.map(e => e.request.method)).to.eql(['GET'])
  })

  it('answers with a mock before the cassette', async () => {
    const cassette = new Cassette('c.har', { match: '**/api/**' })
    cassette.record({ method: 'GET', url: API }, { status: 200, headers: {}, body: 'recorded' })
    const { helper, sent } = createHelper('replay', cassette)
    await mock(helper, { status: 201, headers: { 'x-mocked': 'yes' }, body: 'mocked ✓' })

    await helper._onRequestPaused(request, 'session')
    await helper._interceptRequests(false)
    await helper._onRequestPaused(request, 'session')

    const [mocked, recorded] = sent.filter(s => s.method === 'Fetch.fulfillRequest').map(s => s.params)
    expect(mocked).to.deep.include({ requestId: 'r1', responseCode: 201, responseHeaders: [{ name: 'x-mocked', value: 'yes' }] })
    expect(Buffer.from(mocked.body, 'base64').toString()).to.equal('mocked ✓')
    expect(Buffer.from(recorded.body, 'base64').toString()).to.equal('recorded')
  })

  it('sends every cookie of a mock and fails the request when the mock is refused', async () => {
    const { helper, sent } = createHelper()
    await mock(helper, { status: 200, headers: { 'set-cookie': ['a=1', 'b=2'] }, body: '' })
    const { send } = helper.cdp
    helper.cdp.send = async (method, ...args) => {
      await send(method, ...args)
      if (method === 'Fetch.fulfillRequest') throw new Error('Invalid header')
    }

    await helper._onRequestPaused(request, 'session')

    expect(sent.map(s => s.method)).to.eql(['Fetch.enable', 'Fetch.fulfillRequest', 'Fetch.failRequest'])
    expect(sent[1].params.responseHeaders).to.eql([
      { name: 'set-cookie', value: 'a=1' },
      { name: 'set-cookie', value: 'b=2' },
    ])
    expect(sent[2]).to.deep.include({ params: { requestId: 'r1', errorReason: 'Failed' }, sessionId: 'session' })
  })

  it('keeps long bodies of requests for BrowserRequest when traffic is recorded', async () => {
    const { helper, sent } = createHelper()
    helper.cdp.on = () => {}
    helper._ensureClient = async () => {}
    await helper.startRecordingTraffic()
    helper._trackRequests({})
    await helper.startRecordingTraffic()

    expect(sent.map(s => s.method)).to.eql(['Network.enable', 'Network.enable'])
    expect(sent.map(s => s.params.maxPostDataSize)).to.eql([undefined, 2 ** 31 - 1])
  })

  it('does not record a mocked request and does not mock a received response', async () => {
    const cassette = new Cassette('c.har', { match: '**/api/**' })
    const { helper, sent } = createHelper('record', cassette)
    const response = { responseStatusCode: 200, responseHeaders: [] }
    await mock(helper, { abort: true })

    await helper._onRequestPaused(request, 'session')
    await helper._onRequestPaused({ ...request, ...response }, 'session')

    expect(sent.map(s => s.method)).to.eql(['Fetch.enable', 'Fetch.failRequest', 'Fetch.continueRequest'])
    expect(cassette.entries).to.eql([])
  })

  it('merges patterns of mocks, blocked resources and a cassette', async () => {
    const image = { urlPattern: '*', resourceType: 'Image' }
    const requests = { urlPattern: '*', requestStage: 'Request' }
    const responses = { urlPattern: '*', requestStage: 'Response' }
    const { helper, sent } = createHelper('record', new Cassette('c.har'))
    helper.options.blockResources = ['image']
    await mock(helper, { abort: true })
    helper._useCassette(null)
    await helper._interceptRequests(true)
    await helper._interceptRequests(false)
    helper.options.blockResources = []
    await helper._interceptRequests(false)

    expect(sent.map(s => s.params.patterns)).to.eql([[image, requests, responses], [image, requests], [image], undefined])
    expect(sent.at(-1).method).to.equal('Fetch.disable')
  })

  it('fails a request in replay instead of sending it to the network when the cassette throws', async () => {
    const cassette = new Cassette('c.har', { match: '**/api/**' })
    cassette.find = () => {
      throw new Error('cassette broken')
    }
    const { helper, sent } = createHelper('replay', cassette)

    await helper._onRequestPaused(request, 'session')

    expect(sent.map(s => s.method)).to.eql(['Fetch.failRequest'])
    expect(sent[0].params).to.eql({ requestId: 'r1', errorReason: 'Failed' })
  })

  it('continues a request in record when the cassette throws', async () => {
    const cassette = new Cassette('c.har', { match: '**/api/**' })
    cassette.matches = () => {
      throw new Error('cassette broken')
    }
    const { helper, sent } = createHelper('record', cassette)

    await helper._onRequestPaused(request, 'session')

    expect(sent.map(s => s.method)).to.eql(['Fetch.continueRequest'])
  })

  it('puts the socket script into a page and hears only pages of the running test', async () => {
    const cassette = new Cassette('c.har')
    cassette.sockets = new CassetteSockets(cassette, 'record', true)
    const { helper, sent } = createHelper('record', cassette)
    helper.cdp.on = (event, fn) => (helper.cdp[event] = fn)
    helper.sessionId = 'session'
    await helper._replaceSockets()
    expect(sent.map(s => s.method)).to.eql(['Runtime.addBinding', 'Page.addScriptToEvaluateOnNewDocument'])

    const opened = { name: SOCKET_OUT, payload: JSON.stringify({ id: '1', type: 'open', url: 'wss://app.io/cable' }), executionContextId: 1 }
    helper.cdp['Runtime.bindingCalled'](opened, 'session of the previous test')
    expect(cassette.socketEntries).to.have.length(0)
    helper.cdp['Runtime.bindingCalled'](opened, 'session')
    expect(cassette.socketEntries).to.have.length(1)
  })
})
