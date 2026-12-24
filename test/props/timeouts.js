import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import * as fc from 'fast-check'
import sinon from 'sinon'
import event from '../../lib/event.js'
import registerTimeouts from '../../lib/listener/globalTimeout.js'
import recorder from '../../lib/recorder.js'
import FuncStep from '../../lib/step/func.js'
import { BeforeSuiteHook, AfterSuiteHook, BeforeHook, AfterHook } from '../../lib/mocha/hooks.js'
import store from '../../lib/store.js'
import { TIMEOUT_ORDER } from '../../lib/timeout.js'
import { startScenario, startStep, advance, settle } from './models/timeout.js'

function controlled(title, attempts, leaks) {
  const step = new FuncStep(title)
  step.setCallable(async () => {
    const work = Promise.withResolvers()
    attempts.push(work)
    try {
      await work.promise
    } finally {
      if (work.late) recorder.add('late', () => leaks.push(title), true)
    }
  })
  return step
}

function isolated(check) {
  return async input => {
    const original = event.dispatcher
    const enabled = store.timeouts
    event.dispatcher = new EventEmitter()
    store.timeouts = true
    const clock = sinon.useFakeTimers({ now: 1000, toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    try {
      registerTimeouts()
      await check(input, clock)
      assert.equal(clock.countTimers(), 0)
    } finally {
      clock.restore()
      store.timeouts = enabled
      event.dispatcher = original
    }
  }
}

function settleAttempt(action, attempt) {
  switch (action) {
    case 'reset':
      return recorder.start()
    case 'reject':
      return attempt.reject(new Error('step'))
    case 'resolve':
      return attempt.resolve()
  }
}

async function advanceToBoundary(state, ms, clock, outcomes) {
  await clock.tickAsync(ms)
  const next = advance(state, ms)
  if (next.phase !== 'waiting') return next
  assert.deepEqual(outcomes, [])
  assert.equal(clock.countTimers(), 1)
  await clock.tickAsync(1)
  return advance(next, 1)
}

function terminalEvents(state) {
  if (state.phase === 'cancelled') return []
  return [
    ['second', state.outcome === 'passed' ? 'passed' : 'failed'],
    ['second', 'finished'],
  ]
}

export const timeoutLifecycle = [
  fc.record({
    spent: fc.integer({ min: 1, max: 20 }),
    left: fc.integer({ min: 2, max: 30 }),
    limit: fc.constantFrom(0, 3, 7, 15),
    disabled: fc.boolean(),
    offset: fc.constantFrom(-1, 0, 1),
    action: fc.constantFrom('resolve', 'reject', 'reset'),
    retry: fc.boolean(),
    lateReject: fc.boolean(),
  }),
  isolated(async ({ spent, left, limit, disabled, offset, action, retry, lateReject }, clock) => {
    const budget = spent + left
    const attempts = []
    const leaks = []
    const trace = []
    const outcomes = []
    const first = controlled('first', attempts, leaks)
    const second = controlled('second', attempts, leaks)
    const retries = retry && action === 'resolve' && limit ? 1 : 0
    if (retries) recorder.retry({ retries, minTimeout: 2, maxTimeout: 2 })
    event.emit(event.test.before, { title: 'scenario', totalTimeout: budget / 1000 })
    store.timeouts = !disabled
    for (const phase of ['started', 'passed', 'failed', 'finished']) event.dispatcher.on(event.step[phase], step => trace.push([step.title, phase]))
    let state = startScenario(budget, disabled)
    first.addToRecorder([])
    second.setTimeout(limit, TIMEOUT_ORDER.codeLimitTime)
    const result = second.addToRecorder([]).then(
      () => outcomes.push('passed'),
      error => outcomes.push(error.name),
    )
    state = startStep(state, 0)
    await clock.tickAsync(spent)
    state = settle(advance(state, spent), 'resolve')
    attempts[0].resolve()
    await clock.tickAsync(0)
    assert.deepEqual(trace, [
      ['first', 'started'],
      ['first', 'passed'],
      ['first', 'finished'],
      ['second', 'started'],
    ])
    state = startStep(state, limit, retries)
    const ms = (state.deadline === Infinity ? budget + 10 : state.deadline) + offset
    state = await advanceToBoundary(state, ms, clock, outcomes)
    if (state.phase === 'expired') {
      assert.deepEqual(outcomes, [disabled ? 'TimeoutError' : state.outcome])
    } else {
      assert.deepEqual(outcomes, [])
      settleAttempt(action, attempts.at(-1))
    }
    state = settle(state, action)
    await clock.tickAsync(0)
    const terminal = terminalEvents(state)
    assert.deepEqual(trace.slice(4), terminal)
    if (state.phase === 'completed') assert.deepEqual(outcomes, [state.outcome])
    store.timeouts = true
    recorder.start()
    event.emit(event.test.before, { title: 'next', totalTimeout: 0.05 })
    for (const pending of attempts) {
      pending.late = true
      if (lateReject) pending.reject(new Error('late'))
      else pending.resolve()
    }
    await clock.tickAsync(0)
    await result
    assert.deepEqual(trace.slice(4), terminal)
    assert.deepEqual(leaks, [])
    assert.equal(await recorder.add('next', () => 42), 42)
    const probe = new FuncStep('probe')
    event.emit(event.step.before, probe)
    assert.equal(probe.timeout, 50)
  }),
]

export const timeoutHooks = [
  fc.record({ budget: fc.integer({ min: 5, max: 100 }), kind: fc.constantFrom('Before', 'After', 'BeforeSuite', 'AfterSuite') }),
  isolated(async ({ budget, kind }, clock) => {
    const hooks = { Before: BeforeHook, After: AfterHook, BeforeSuite: BeforeSuiteHook, AfterSuite: AfterSuiteHook }
    const hook = new hooks[kind]({})
    event.emit(event.suite.before, { title: 'suite', totalTimeout: budget / 1000 })
    event.emit(event.test.before, { title: 'first' })
    event.emit(event.hook.started, hook)
    const task = new FuncStep('hook')
    task.setCallable(() => new Promise(resolve => setTimeout(resolve, 3)))
    const done = task.addToRecorder([])
    await clock.tickAsync(3)
    await done
    event.emit(event.hook.finished, hook)
    const probe = new FuncStep('probe')
    event.emit(event.step.before, probe)
    assert.equal(probe.timeout, kind.endsWith('Suite') ? budget : budget - 3)
    event.emit(event.test.before, { title: 'next' })
    const next = new FuncStep('next')
    event.emit(event.step.before, next)
    assert.equal(next.timeout, budget)
  }),
]
