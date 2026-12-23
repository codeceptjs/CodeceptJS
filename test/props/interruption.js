import assert from 'node:assert/strict'
import { setImmediate as turn } from 'node:timers/promises'
import * as fc from 'fast-check'
import sinon from 'sinon'
import recorder from '../../lib/recorder.js'
import container from '../../lib/container.js'
import event from '../../lib/event.js'
import { within } from '../../lib/effects.js'
import session from '../../lib/session.js'
import FuncStep from '../../lib/step/func.js'
import { injected, test as wrap, teardown } from '../../lib/mocha/asyncWrapper.js'
import { TimeoutError } from '../../lib/timeout.js'
import { createTest } from '../../lib/mocha/test.js'

export const lateInjection = [
  fc.record({ reset: fc.boolean(), retry: fc.boolean(), step: fc.boolean(), forced: fc.boolean() }),
  async ({ reset, retry, step, forced }) => {
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const gate = Promise.withResolvers()
    const events = []
    const before = () => events.push('before')
    event.dispatcher.on(event.step.before, before)
    try {
      let attempts = 0
      if (retry) recorder.retry({ retries: 1, minTimeout: 0 })
      const task = recorder.add(
        'timeout',
        async () => {
          if (++attempts > 1) return 'retried'
          await gate.promise
          recorder.retry(3)
          if (step) {
            const late = new FuncStep('late')
            late.setCallable(() => events.push('late'))
            late.addToRecorder([])
          } else recorder.add('late', () => events.push('late'), forced)
        },
        false,
        retry,
        5,
      )
      const result = task.catch(err => err)
      // Reset either while the original attempt is pending or after recovery.
      const interrupted = reset && !retry
      await clock.tickAsync(interrupted ? 1 : 10)
      if (retry) assert.equal(await result, 'retried')
      else if (!interrupted) {
        assert((await result) instanceof TimeoutError)
        await recorder.catchWithoutStop(() => {})
      }
      if (reset) recorder.start()
      const rules = [...recorder.retries]
      const fresh = Promise.withResolvers()
      recorder.add('fresh', () => fresh.promise)
      gate.resolve()
      await result
      await turn()
      fresh.resolve()
      await recorder.promise()
      assert.deepEqual(events, [])
      assert.deepEqual(recorder.retries, rules)
      assert.equal(clock.countTimers(), 0)
    } finally {
      gate.resolve()
      clock.restore()
      event.dispatcher.off(event.step.before, before)
    }
  },
]

export const dynamicQueue = [
  fc.record({ depth: fc.integer({ min: 1, max: 6 }), fail: fc.boolean(), delayed: fc.boolean() }),
  async ({ depth, fail, delayed }) => {
    const trace = []
    const failure = new Error('nested task')
    function enqueue(i) {
      recorder.add('child', async () => {
        if (delayed) await turn()
        trace.push(i)
        if (i < depth) enqueue(i + 1)
        else if (fail) throw failure
      })
    }
    const test = wrap({
      fn() {
        enqueue(0)
      },
      timeout() {},
    })
    const done = Promise.withResolvers()
    const finished = () => {
      recorder.add('listener cleanup', async () => {
        if (delayed) await turn()
        trace.push('cleanup')
      })
    }
    event.dispatcher.once(event.test.finished, finished)
    test.fn(err => {
      trace.push('done')
      done.resolve(err)
    })
    try {
      assert.equal(await done.promise, fail ? failure : undefined)
      await turn()
      assert.deepEqual(trace, [...Array.from({ length: depth + 1 }, (_, i) => i), 'cleanup', 'done'])
    } finally {
      event.dispatcher.off(event.test.finished, finished)
    }
  },
]

export const scopes = [
  fc.record({
    stack: fc.array(fc.constantFrom('within', 'a', 'b'), { minLength: 1, maxLength: 3 }),
    failure: fc.constantFrom('none', 'throw', 'reject', 'queued'),
  }),
  async ({ stack, failure }) => {
    const trace = []
    const stopped = []
    const error = new Error('scope')
    const baseline = [event.step.before, event.step.after, event.test.after].map(name => event.dispatcher.listenerCount(name))
    // Only supply the lifecycle protocol. No browser or helper code is loaded.
    const stub = sinon.stub(container, 'helpers').returns({
      scope: {
        _withinBegin: () => trace.push('+within'),
        _withinEnd: async () => {
          await turn()
          trace.push('-within')
        },
        _session: () => ({
          start: name => name,
          loadVars: name => trace.push('+' + name),
          restoreVars: async () => {
            await turn()
            trace.push('-session')
          },
          stop: async name => {
            await turn()
            stopped.push(name)
          },
        }),
      },
    })
    function enter(i) {
      if (i < stack.length) {
        const name = stack[i]
        const next = () => enter(i + 1)
        return name === 'within' ? within('ctx', next) : session(name, next)
      }
      if (failure === 'throw') throw error
      if (failure === 'reject') return Promise.reject(error)
      recorder.add('leaf', () => {
        if (failure === 'queued') throw error
      })
    }
    try {
      const result = await enter(0).catch(err => err)
      assert.equal(result, failure === 'none' ? undefined : error)
      assert.equal(recorder.getCurrentSessionId(), null)
      assert.deepEqual(trace, [...stack.map(name => '+' + name), ...stack.toReversed().map(name => (name === 'within' ? '-within' : '-session'))])
    } finally {
      recorder.start()
      event.dispatcher.emit(event.test.after, {})
      try {
        await recorder.promise()
      } finally {
        stub.restore()
      }
    }
    assert.deepEqual(stopped, [...new Set(stack.filter(name => name !== 'within'))])
    assert.deepEqual(
      [event.step.before, event.step.after, event.test.after].map(name => event.dispatcher.listenerCount(name)),
      baseline,
    )
  },
]

export const afterCleanup = [
  fc.record({ hook: fc.boolean(), fail: fc.boolean(), delayed: fc.boolean(), count: fc.integer({ min: 1, max: 4 }) }),
  async ({ hook, fail, delayed, count }) => {
    const error = new Error('async teardown')
    const trace = []
    const cleanup = () => {
      for (let i = 0; i < count; i++) {
        recorder.add('cleanup', async () => {
          if (delayed) await turn()
          trace.push(i)
          if (!hook && fail && i === count - 1) throw error
        })
      }
    }
    const close = () =>
      recorder.addCleanup(async () => {
        await turn()
        trace.push('closed')
      })
    event.dispatcher.once(event.test.after, cleanup)
    event.dispatcher.once(event.test.after, close)
    const done = Promise.withResolvers()
    try {
      const complete = err => {
        trace.push('done')
        done.resolve(err)
      }
      const currentTest = createTest('cleanup')
      if (hook) {
        const after = injected(
          async () => {
            await turn()
            throw error
          },
          { eachTest: fn => fn(currentTest) },
          'after',
        )
        after.call({ test: {} }, complete)
      } else {
        teardown({ currentTest })(complete)
      }
      assert.equal(await done.promise, hook || fail ? error : undefined)
      await turn()
      assert.deepEqual(trace, [...Array.from({ length: count }, (_, i) => i), 'closed', 'done'])
      recorder.startUnlessRunning()
      assert.equal(await recorder.add('next test', () => 42), 42)
    } finally {
      event.dispatcher.off(event.test.after, cleanup)
      event.dispatcher.off(event.test.after, close)
    }
  },
]

export const retryBoundary = [
  fc.record({ resetDuringRetry: fc.boolean(), retries: fc.integer({ min: 1, max: 4 }) }),
  async ({ resetDuringRetry, retries }) => {
    const original = new Error('failure')
    const entered = Promise.withResolvers()
    const resume = Promise.withResolvers()
    let attempts = 0
    let retriesStarted = 0
    recorder.retry({
      retries,
      beforeRetry: async () => {
        retriesStarted++
        entered.resolve()
        if (resetDuringRetry) {
          await resume.promise
          recorder.retry(99)
          recorder.add('abandoned hook', () => attempts++, true)
        }
      },
    })
    if (!resetDuringRetry) {
      await assert.rejects(recorder.throw(original), err => err === original)
      assert.equal(retriesStarted, 0)
      return
    }
    const abandoned = recorder.add('retrying', () => {
      attempts++
      throw original
    })
    await entered.promise
    recorder.start()
    await assert.rejects(abandoned, err => err === original)
    resume.resolve()
    await resume.promise
    assert.equal(attempts, 1)
    assert.equal(retriesStarted, 1)
    assert.equal(recorder.retries.length, 1)
    assert.equal(await recorder.add('control', () => 42), 42)
    assert.equal(attempts, 1)
  },
]
