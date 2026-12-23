import assert from 'node:assert/strict'
import { setImmediate as turn } from 'node:timers/promises'
import * as fc from 'fast-check'
import sinon from 'sinon'
import recorder from '../../lib/recorder.js'
import event from '../../lib/event.js'
import output from '../../lib/output.js'
import { injected, test as wrap } from '../../lib/mocha/asyncWrapper.js'

async function observe(events, execute) {
  const trace = []
  const listeners = events.map(name => {
    const listener = () => trace.push(name)
    event.dispatcher.on(name, listener)
    return [name, listener]
  })
  try {
    await execute(trace)
  } finally {
    for (const [name, listener] of listeners) event.dispatcher.off(name, listener)
  }
}

const scenario = fc.record({
  steps: fc.array(fc.constantFrom('sync', 'microtask', 'turn'), { maxLength: 8 }),
  mode: fc.constantFrom('sync', 'async', 'await'),
  failure: fc.constantFrom('none', 'body', 'step'),
  position: fc.nat(8),
  teardownFails: fc.boolean(),
})

function runScenarioStep(kind, id, completed, error) {
  switch (kind) {
    case 'fail':
      throw error
    case 'turn':
      return turn().then(() => completed.push(id))
    case 'microtask':
      return Promise.resolve().then(() => completed.push(id))
    case 'sync':
      completed.push(id)
  }
}

async function runScenario({ steps, mode, failure, position, teardownFails }) {
  const error = new Error('scenario')
  const completed = []
  const index = Math.min(position, steps.length)
  if (failure === 'step') steps = steps.toSpliced(index, 0, 'fail')
  function enqueue(kind, id) {
    return recorder.add('step ' + id, () => runScenarioStep(kind, id, completed, error))
  }
  function body() {
    steps.forEach(enqueue)
    if (failure === 'body') throw error
  }
  async function asyncBody() {
    if (mode === 'await') {
      for (const [id, kind] of steps.entries()) await enqueue(kind, id)
    } else {
      body()
    }
    if (failure === 'body') throw error
  }
  const test = wrap({ fn: mode === 'sync' ? body : asyncBody, timeout() {} })
  const { started, passed, failed, finished } = event.test
  const success = failure === 'none'
  const expected = Array.from({ length: failure === 'step' ? index : steps.length }, (_, i) => i)
  const calls = []
  const done = Promise.withResolvers()
  const teardown = () => {
    if (!success && teardownFails) recorder.add('teardown', () => Promise.reject(new Error('cleanup')))
  }
  event.dispatcher.on(finished, teardown)
  try {
    await observe([started, passed, failed, finished], async trace => {
      test.fn(err => {
        calls.push({ err, steps: [...completed] })
        done.resolve()
      })
      await done.promise
      await turn()
      assert.deepEqual(trace, [started, success ? passed : failed, finished])
      assert.equal(calls.length, 1)
      assert.equal(calls[0].err, success ? undefined : error)
      assert.deepEqual(calls[0].steps, expected)
      assert.deepEqual(completed, expected)
    })
  } finally {
    event.dispatcher.off(finished, teardown)
  }
}

export const isolation = [
  scenario,
  async input => {
    const log = sinon.stub(output, 'error')
    try {
      await runScenario(input)
      assert.equal(log.callCount, Number(input.failure !== 'none' && input.teardownFails))
      recorder.start()
      await runScenario({ steps: ['turn', 'sync'], mode: 'async', failure: 'none', position: 0 })
      assert.equal(recorder.getCurrentSessionId(), null)
    } finally {
      log.restore()
    }
  },
]

export const hooks = [
  fc.record({
    name: fc.constantFrom('before', 'after', 'beforeSuite', 'afterSuite'),
    retries: fc.nat(2),
    failures: fc.nat(3),
    queued: fc.boolean(),
  }),
  async ({ name, retries, failures, queued }) => {
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const pending = {}
    const previous = { state: 'passed' }
    const suite = {
      opts: { ['retry' + name[0].toUpperCase() + name.slice(1)]: retries },
      eachTest: fn => [previous, pending].forEach(fn),
    }
    const error = new Error('hook')
    let attempts = 0
    const hook = injected(() => {
      const fail = ++attempts <= failures
      if (fail && !queued) throw error
      recorder.add('hook task', async () => {
        if (fail) throw error
      })
    }, suite, name)
    const calls = []
    const { started, passed, failed, finished } = event.hook
    const success = failures <= retries
    try {
      await observe([started, passed, failed, finished], async trace => {
        hook.call({ test: {} }, err => calls.push(err))
        await turn()
        await clock.tickAsync(10000)
        await turn()
        assert.equal(attempts, Math.min(failures, retries) + 1)
        assert.equal(calls.length, 1)
        assert.equal(calls[0], success ? undefined : error)
        assert.equal(previous.err, undefined)
        assert.equal(pending.err, success ? undefined : error)
        assert.deepEqual(trace, [started, success ? passed : failed, finished])
        assert.equal(clock.countTimers(), 0)
      })
    } finally {
      clock.restore()
    }
  },
]
