import assert from 'node:assert/strict'
import * as fc from 'fast-check'
import sinon from 'sinon'
import { EventEmitter } from 'node:events'
import event from '../../lib/event.js'
import globalTimeout from '../../lib/listener/globalTimeout.js'
import FuncStep from '../../lib/step/func.js'
import StepConfig from '../../lib/step/config.js'
import recorder from '../../lib/recorder.js'
import { getCurrentTimeout, TIMEOUT_ORDER, TimeoutError } from '../../lib/timeout.js'
import { commands, initialState } from './models/retry.js'

const duration = fc.oneof(fc.constant(undefined), fc.constant(0), fc.integer({ min: 1, max: 5000 }))
const orders = Object.keys(TIMEOUT_ORDER)

export const timeoutPrecedence = [
  fc.record({
    values: fc.record(Object.fromEntries(orders.map(name => [name, duration]))),
    order: fc.shuffledSubarray(orders, { minLength: orders.length }),
  }),
  async ({ values, order }) => {
    const limit = values.stepTimeoutHard ?? values.codeLimitTime ?? values.stepTimeoutSoft
    const cap = values.testOrSuite
    const expected = cap && (!limit || cap < limit) ? cap : (limit ?? cap)
    const entries = order.map(key => [TIMEOUT_ORDER[key], values[key]])
    assert.equal(getCurrentTimeout(new Map(entries)), expected)
    assert.equal(getCurrentTimeout(new Map(entries.reverse())), expected)
  },
]

const command = fc.oneof(
  fc.record({ name: fc.constant('advance'), value: fc.constantFrom(1, 3, 9, 10, 11, 13, 24) }),
  fc.record({ name: fc.constant('release'), value: fc.boolean() }),
  fc.record({ name: fc.constantFrom('reject', 'resolve', 'reset') }),
)

function runRetryCommand(state, attempts, clock, name, value) {
  const active = attempts.at(-1)
  switch (name) {
    case 'advance':
      return clock.tickAsync(value)
    case 'resolve':
      active.resolve('passed')
      break
    case 'reject':
      active.reject(new Error('failed'))
      break
    case 'release': {
      const late = attempts[state.expired[0] - 1]
      late.abandoned = true
      if (value) late.reject(new Error('late'))
      else late.resolve('late')
      break
    }
    case 'reset':
      recorder.start()
      if (state.phase !== 'running') break
      active.abandoned = true
      active.reject(new Error('cancelled'))
      break
  }
  return clock.tickAsync(0)
}

async function checkRetryState(state, outcomes, clock) {
  switch (state.phase) {
    case 'running':
    case 'waiting':
      assert.equal(clock.countTimers(), 1)
      assert.deepEqual(outcomes, [])
      return
    case 'cancelled':
      assert.equal(clock.countTimers(), 0)
      assert.equal(outcomes.length, 1)
      assert.equal(await recorder.add('probe', () => 42), 42)
      return
    default:
      assert.equal(clock.countTimers(), 0)
      assert.deepEqual(outcomes, [state.phase])
  }
}

async function controlledAttempt(attempts, leaked) {
  const pending = Promise.withResolvers()
  attempts.push(pending)
  try {
    return await pending.promise
  } finally {
    if (pending.abandoned) {
      recorder.retry(99)
      recorder.add('late task', () => leaked.push('late'), true)
    }
  }
}

export const retryLifecycle = [
  fc.record({ limit: fc.nat(3), actions: fc.array(command, { minLength: 1, maxLength: 20 }) }),
  async ({ limit, actions }) => {
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const state = initialState(limit)
    const attempts = []
    const leaked = []
    const outcomes = []
    recorder.retry({ retries: limit, factor: 1, minTimeout: 3, maxTimeout: 3 })
    const task = recorder.add('controlled', () => controlledAttempt(attempts, leaked), false, true, 10)
    const settled = task.then(
      value => outcomes.push(value),
      error => outcomes.push(error instanceof TimeoutError ? 'timedOut' : error.message),
    )

    async function run({ name, value }) {
      const operation = commands[name]
      if (!operation.enabled(state)) return
      await runRetryCommand(state, attempts, clock, name, value)
      operation.apply(state, value)
      assert.equal(attempts.length, state.attempt)
      await checkRetryState(state, outcomes, clock)
      assert.equal(recorder.retries.length, 1)
      assert.deepEqual(leaked, [])
    }

    try {
      await clock.tickAsync(0)
      for (const action of actions) await run(action)
      await run({ name: 'advance', value: 100 })
      while (state.expired.length) await run({ name: 'release', value: true })
      await settled
    } finally {
      for (const attempt of attempts) attempt.resolve()
      await clock.tickAsync(0)
      clock.restore()
    }
  },
]

export const retryPolicy = [
  fc.record({
    rules: fc.array(fc.record({ kind: fc.constantFrom('all', 'network', 'assertion'), retries: fc.nat(3) }), { minLength: 1, maxLength: 5 }),
    kind: fc.constantFrom('network', 'assertion'),
    failures: fc.nat(5),
    hookFails: fc.boolean(),
  }),
  async ({ rules, kind, failures, hookFails }) => {
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const hooks = []
      for (const [index, rule] of rules.entries()) {
        recorder.retry({
          retries: rule.retries,
          when: rule.kind === 'all' ? undefined : error => error.message === rule.kind,
          beforeRetry: async number => {
            hooks.push([index, number])
            if (hookFails) throw new Error('hook')
          },
        })
      }
      const selected = rules.findLast(rule => rule.kind === 'all') ?? rules.findLast(rule => rule.kind === kind)
      const retries = Math.min(selected?.retries ?? 0, failures)
      let calls = 0
      const result = recorder
        .add('policy', () => {
          if (++calls <= failures) throw new Error(kind)
          return 'passed'
        })
        .catch(error => error.message)
      await clock.tickAsync(10)
      const interrupted = hookFails && retries > 0
      assert.equal(await result, interrupted ? 'hook' : failures > retries ? kind : 'passed')
      assert.equal(calls, interrupted ? 1 : retries + 1)
      assert.deepEqual(
        hooks,
        Array.from({ length: interrupted ? 1 : retries }, (_, i) => [rules.indexOf(selected), i + 2]),
      )
      assert.equal(clock.countTimers(), 0)
    } finally {
      clock.restore()
    }
  },
]

export const retryBudget = [
  fc.record({ budget: fc.integer({ min: 5, max: 40 }), perAttempt: fc.integer({ min: 2, max: 15 }), delay: fc.integer({ min: 1, max: 10 }), retries: fc.integer({ min: 1, max: 4 }) }),
  async ({ budget, perAttempt, delay, retries }) => {
    const previous = event.dispatcher
    event.dispatcher = new EventEmitter()
    const clock = sinon.useFakeTimers({ now: 1000, toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const pending = []
    try {
      globalTimeout()
      event.emit(event.test.before, { title: 'budget', totalTimeout: budget / 1000 })
      const trace = []
      for (const phase of ['started', 'passed', 'failed', 'finished']) event.dispatcher.on(event.step[phase], () => trace.push(phase))
      const step = new FuncStep('bounded')
      step.setCallable(() => {
        const attempt = Promise.withResolvers()
        pending.push(attempt)
        return attempt.promise
      })
      const config = new StepConfig().timeout(perAttempt / 1000).retry({ retries, minTimeout: delay, maxTimeout: delay })
      let outcome
      const task = step.addToRecorder([config]).catch(error => {
        outcome = error
      })
      const expected = Math.min(retries + 1, Math.ceil(budget / (perAttempt + delay)))
      const duration = Math.min(budget, retries * (perAttempt + delay) + perAttempt)
      await clock.tickAsync(duration - 1)
      assert.equal(outcome, undefined)
      await clock.tickAsync(1)
      assert.equal(outcome?.name, duration === budget ? 'TestTimeoutError' : 'StepTimeoutError')
      await task
      assert.equal(pending.length, expected)
      assert.deepEqual(trace, ['started', 'failed', 'finished'])
      assert.equal(recorder.retries.length, 0)
      assert.equal(clock.countTimers(), 0)
    } finally {
      for (const attempt of pending) attempt.reject(new Error('late'))
      await clock.tickAsync(0)
      clock.restore()
      event.dispatcher = previous
    }
  },
]

export const retryHookDeadline = [
  fc.record({ budget: fc.integer({ min: 5, max: 100 }), reject: fc.boolean() }),
  async ({ budget, reject }) => {
    const clock = sinon.useFakeTimers({ now: 1000, toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const hook = Promise.withResolvers()
    const trace = []
    try {
      recorder.retry({
        retries: 2,
        beforeRetry: async number => {
          trace.push(number)
          try {
            await hook.promise
          } finally {
            recorder.retry(99)
            recorder.add('late hook', () => trace.push('late'), true)
          }
        },
      })
      const result = recorder.add(
        'fail',
        () => {
          trace.push('run')
          throw new Error('first')
        },
        false,
        true,
        2,
        () => budget,
      )
      const failed = assert.rejects(result, TimeoutError)
      await clock.tickAsync(budget)
      await failed
      if (reject) hook.reject(new Error('late'))
      else hook.resolve()
      await clock.tickAsync(budget)
      assert.deepEqual(trace, ['run', 2])
      assert.equal(recorder.retries.length, 1)
      assert.equal(clock.countTimers(), 0)
    } finally {
      hook.resolve()
      clock.restore()
    }
  },
]
