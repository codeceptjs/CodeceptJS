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
import { scopePlan } from './models/scopes.js'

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

async function closeSessions(stub, expectedError) {
  try {
    recorder.start()
    event.dispatcher.emit(event.test.after, {})
    if (expectedError) await assert.rejects(recorder.promise(), error => error === expectedError)
    else await recorder.promise()
  } finally {
    stub.restore()
  }
}

function scopeLeaf(failure, error) {
  switch (failure) {
    case 'throw':
      throw error
    case 'reject':
      return Promise.reject(error)
    case 'queued':
      recorder.add('leaf', () => {
        throw error
      })
      return
    case 'none':
      recorder.add('leaf', () => {})
  }
}

export const scopes = [
  fc.record({
    stack: fc.array(fc.constantFrom('within', 'a', 'b', 'constructor', '__proto__'), { minLength: 1, maxLength: 3 }),
    failure: fc.constantFrom('none', 'throw', 'reject', 'queued'),
  }),
  async ({ stack, failure }) => {
    const trace = []
    const plan = scopePlan(stack)
    const started = []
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
          start: name => {
            started.push(name)
            return name
          },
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
      if (i === stack.length) return scopeLeaf(failure, error)
      const name = stack[i]
      const next = () => enter(i + 1)
      return name === 'within' ? within('ctx', next) : session(name, next)
    }
    try {
      const result = await enter(0).catch(err => err)
      assert.equal(result, failure === 'none' ? undefined : error)
      assert.equal(recorder.getCurrentSessionId(), null)
      assert.deepEqual(trace, plan.trace)
      assert.deepEqual(started, plan.sessions)
    } finally {
      await closeSessions(stub)
    }
    assert.deepEqual(stopped, plan.sessions)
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

function createPage(depth, failure, error, steps) {
  return {
    async visit(level) {
      await turn()
      if (level > 1) return container.support('propertyPage').visit(level - 1)
      switch (failure) {
        case 'throw':
          throw error
        case 'reject':
          return Promise.reject(error)
      }
      const step = new FuncStep('leaf')
      steps.push(step)
      step.setCallable(() => {
        if (failure === 'step') throw error
      })
      await step.addToRecorder([])
    },
    async open() {
      return within('context', () => container.support('propertyPage').visit(depth))
    },
  }
}

function checkParents(step, depth, outer) {
  const chain = []
  for (let parent = step.metaStep; parent; parent = parent.metaStep) {
    assert(chain.length < depth + 2)
    chain.push(parent.actor)
  }
  assert.deepEqual(chain, [...Array(depth).fill('propertyPage'), 'Within', ...(outer ? ['propertyPage'] : [])])
}

export const pageScopes = [
  fc.record({ depth: fc.integer({ min: 1, max: 3 }), failure: fc.constantFrom('none', 'throw', 'reject', 'step'), outer: fc.boolean() }),
  async ({ depth, failure, outer }) => {
    const error = new Error('page')
    const trace = []
    const baseline = event.dispatcher.listenerCount(event.step.before)
    const steps = []
    const stub = sinon.stub(container, 'helpers').returns({
      scope: {
        _withinBegin: () => trace.push('+within'),
        _withinEnd: () => trace.push('-within'),
      },
    })
    const page = createPage(depth, failure, error, steps)
    await container.clear({}, { propertyPage: page })
    try {
      const proxy = container.support('propertyPage')
      const task = outer ? proxy.open() : within('context', () => proxy.visit(depth))
      assert.equal(await task.catch(err => err), failure === 'none' ? undefined : error)
      assert.deepEqual(trace, ['+within', '-within'])
      assert.equal(recorder.getCurrentSessionId(), null)
      assert.equal(event.dispatcher.listenerCount(event.step.before), baseline)
      if (steps.length) checkParents(steps[0], depth, outer)
    } finally {
      stub.restore()
      delete container.supportObjects().propertyPage
      await container.clear()
    }
  },
]

function createSession({ opened, loaded, restored, closed }, total, failure, error) {
  let name
  return {
    async start(id) {
      name = id
      opened.push(id)
      return { id }
    },
    loadVars(vars) {
      loaded.push(vars.id)
    },
    async restoreVars() {
      await turn()
      restored.push(name)
      if (failure === 'restore' && restored.length === total) throw error
    },
    async stop(vars) {
      await turn()
      closed.push(vars.id)
      if (failure === 'stop' && closed.length === 1) throw error
    },
  }
}

export const sessionLifecycle = [
  fc.record({
    names: fc.array(fc.constantFrom('alice', 'bob', 'constructor', '__proto__'), { minLength: 2, maxLength: 6 }),
    failure: fc.constantFrom('none', 'body', 'restore', 'stop'),
  }),
  async ({ names, failure }) => {
    const opened = []
    const loaded = []
    const closed = []
    const restored = []
    const error = new Error(failure)
    const baseline = event.dispatcher.listenerCount(event.test.after)
    const scope = { _session: () => createSession({ opened, loaded, restored, closed }, names.length, failure, error) }
    const stub = sinon.stub(container, 'helpers').returns({ scope })
    try {
      for (const [i, name] of names.entries()) {
        const task = session(name, async () => {
          await turn()
          if (failure === 'body' && i === names.length - 1) throw error
        })
        if (i === names.length - 1 && ['body', 'restore'].includes(failure)) await assert.rejects(task, e => e === error)
        else await task
        assert.equal(recorder.getCurrentSessionId(), null)
      }
      assert.deepEqual(opened, [...new Set(names)])
      assert.deepEqual(loaded, names)
      assert.deepEqual(restored, names)
    } finally {
      await closeSessions(stub, failure === 'stop' ? error : undefined)
    }
    assert.deepEqual(closed, opened)
    assert.equal(event.dispatcher.listenerCount(event.test.after), baseline)
  },
]
