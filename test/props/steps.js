import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { setImmediate as turn } from 'node:timers/promises'
import * as fc from 'fast-check'
import sinon from 'sinon'
import output from '../../lib/output.js'
import event from '../../lib/event.js'
import recorder from '../../lib/recorder.js'
import store from '../../lib/store.js'
import registerSteps from '../../lib/listener/steps.js'
import registerStore from '../../lib/listener/store.js'
import FuncStep from '../../lib/step/func.js'
import StepConfig from '../../lib/step/config.js'

// Keep process-wide plugin subscriptions intact while testing dispatcher cleanup.
function isolated(check) {
  return async input => {
    const original = event.dispatcher
    event.dispatcher = new EventEmitter()
    try {
      await check(input)
    } finally {
      event.dispatcher = original
      store.currentTest = null
      store.currentStep = null
      store.stepOptions = null
    }
  }
}

const groups = ['test', 'step', 'suite', 'hook', 'bddStep', 'all', 'workers', 'multiple']
const names = groups.flatMap(group => Object.values(event[group]))
export const subscriptions = [
  fc.array(fc.record({ name: fc.constantFrom(...names), once: fc.boolean(), emits: fc.nat(3) }), { minLength: 1, maxLength: 12 }),
  isolated(async commands => {
    for (const { name, once, emits } of commands) {
      let calls = 0
      const listen = () => calls++
      if (once) event.dispatcher.once(name, listen)
      else event.dispatcher.on(name, listen)
      for (let i = 0; i < emits; i++) event.emit(name)
      assert.equal(calls, once ? Math.min(emits, 1) : emits)
      event.cleanDispatcher()
      event.emit(name)
      assert.equal(calls, once ? Math.min(emits, 1) : emits)
      assert.equal(event.dispatcher.listenerCount(name), 0)
    }
  }),
]

function begin(title) {
  const test = { title }
  event.emit(event.test.before, test)
  event.emit(event.test.started, test)
  return test
}

function end(test) {
  event.emit(event.test.finished, test)
  event.emit(event.test.after, test)
}

function observe() {
  registerStore()
  registerSteps()
  const trace = []
  for (const phase of ['started', 'passed', 'failed', 'finished']) {
    event.dispatcher.on(event.step[phase], step => trace.push([step.title, phase]))
  }
  return trace
}

function enqueue(title, fn, position) {
  const step = new FuncStep(title)
  step.setCallable(fn)
  return step.addToRecorder([new StepConfig({ elementIndex: position })])
}

export const stepTrace = [
  fc.array(fc.constantFrom('sync', 'async', 'throw', 'reject'), { minLength: 1, maxLength: 8 }),
  isolated(async commands => {
    const trace = observe()
    const test = begin('scenario')
    const calls = []
    const error = new Error('step')
    const failed = commands.findIndex(c => c === 'throw' || c === 'reject')
    const expected = []
    commands.forEach((kind, i) => {
      const name = 'step' + i
      if (failed < 0 || i <= failed) {
        expected.push([name, 'started'], [name, failed === i ? 'failed' : 'passed'], [name, 'finished'])
      }
      enqueue(name, () => {
        calls.push([store.currentStep.title, store.stepOptions?.elementIndex])
        if (kind === 'throw') throw error
        if (kind === 'reject') return Promise.reject(error)
        return kind === 'async' ? turn(i) : i
      }, i + 1)
    })
    if (failed >= 0) await assert.rejects(recorder.promise(), err => err === error)
    else assert.equal(await recorder.promise(), commands.length - 1)
    end(test)
    assert.deepEqual(trace, expected)
    const executed = commands.slice(0, failed < 0 ? commands.length : failed + 1)
    assert.deepEqual(calls, executed.map((_, i) => ['step' + i, i + 1]))
    assert.deepEqual(test.steps.map(step => step.title), calls.map(([name]) => name))
    assert.equal(store.currentStep, null)
    assert.equal(store.stepOptions, null)
  }),
]

export const lateStep = [
  fc.record({ reject: fc.boolean(), queued: fc.nat(3), catchErrors: fc.boolean() }),
  isolated(async ({ reject, queued, catchErrors }) => {
    const trace = observe()
    const first = begin('first')
    const old = Promise.withResolvers()
    enqueue('old', () => old.promise, 1)
    const unexpected = []
    for (let i = 0; i < queued; i++) enqueue('old' + i, () => unexpected.push(i), 1)
    if (catchErrors) recorder.catch()
    const abandoned = recorder.promise().catch(err => err)
    await turn()
    end(first)
    const cleared = store.currentStep === null && store.stepOptions === null
    recorder.start()
    recorder.errHandler(err => unexpected.push(err))
    const second = begin('second')
    const fresh = Promise.withResolvers()
    const result = enqueue('fresh', () => fresh.promise, 2)
    await turn()
    const boundary = trace.length
    if (reject) old.reject(new Error('old'))
    else old.resolve()
    await abandoned
    await turn()
    const active = store.currentStep?.title
    fresh.resolve(42)
    assert.equal(await result, 42)
    end(second)
    assert.deepEqual(unexpected, [])
    assert(cleared)
    assert.equal(active, 'fresh')
    assert.equal(recorder.isRunning(), true)
    assert.deepEqual(trace.slice(boundary), [['fresh', 'passed'], ['fresh', 'finished']])
    assert.deepEqual(second.steps.map(step => step.title), ['fresh'])
  }),
]

export const hookBoundary = [
  fc.record({ failed: fc.boolean(), steps: fc.nat(3) }),
  isolated(async ({ failed, steps }) => {
    observe()
    const hook = { ctx: { test: { title: 'setup' } }, toCode: () => 'setup' }
    event.emit(event.hook.started, hook)
    for (let i = 0; i < steps; i++) await enqueue('setup', () => i, 1)
    event.emit(failed ? event.hook.failed : event.hook.passed, hook)
    event.emit(event.hook.finished, hook)
    recorder.start()
    const next = begin('next')
    await enqueue('control', () => true, 1)
    end(next)
    assert.deepEqual(next.steps.map(step => step.title), ['control'])
    assert.equal(hook.ctx.test.steps.length, steps)
  }),
]

// Work on the actual dispatcher so its rejection handling is exercised.
export const listenerErrors = [
  fc.record({ once: fc.boolean(), late: fc.boolean(), count: fc.integer({ min: 1, max: 4 }) }),
  async ({ once, late, count }) => {
    const name = event.step.comment
    const baseline = event.dispatcher.listenerCount(name)
    const error = new Error('listener failed')
    const gate = Promise.withResolvers()
    const log = sinon.stub(output, 'error')
    const listener = async () => {
      if (late) await gate.promise
      throw error
    }
    try {
      if (once) event.dispatcher.once(name, listener)
      else event.dispatcher.on(name, listener)
      for (let i = 0; i < count; i++) event.emit(name, 'comment')
      event.dispatcher.off(name, listener)
      recorder.start()
      gate.resolve()
      await turn()
      const reports = log.args.filter(([message]) => message === error.stack)
      assert.equal(reports.length, once ? 1 : count)
      assert.equal(event.dispatcher.listenerCount(name), baseline)
      assert.equal(await recorder.add('control', () => 42), 42)
    } finally {
      gate.resolve()
      event.dispatcher.off(name, listener)
      log.restore()
    }
  },
]
