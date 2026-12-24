import assert from 'node:assert/strict'
import { setImmediate as turn } from 'node:timers/promises'
import * as fc from 'fast-check'
import sinon from 'sinon'
import recorder from '../../lib/recorder.js'
import { TimeoutError } from '../../lib/timeout.js'
import { runTask } from './task.js'
import { expectedQueue, nextSessions, taskCommands, sessionCommands } from './models/recorder.js'

function enqueueTask(command, id, trace) {
  if (command === 'recover') {
    recorder.catchWithoutStop(error => trace.push(error.message))
    return
  }
  const error = new Error('failure ' + id)
  recorder.add(String(id), () => {
    trace.push(id)
    return runTask(command, error)
  })
}

export const ordering = [
  fc.array(fc.constantFrom(...taskCommands), { minLength: 1, maxLength: 30 }),
  async commands => {
    const expected = expectedQueue(commands)
    const actual = []
    commands.forEach((command, id) => enqueueTask(command, id, actual))
    await recorder.catch(error => actual.push(error.message))
    assert.deepEqual(actual, expected.trace)
    assert.equal(recorder.isRunning(), expected.running)
  },
]

function runSessionCommand(command) {
  const current = recorder.getCurrentSessionId()
  switch (command) {
    case 'reset':
      return recorder.reset()
    case 'restore':
      if (current) recorder.session.restore(current)
      return
    case 'nest':
      return recorder.session.start(current ?? 'a', { nested: true })
    default:
      return recorder.session.start(command)
  }
}

export const sessions = [
  fc.array(fc.constantFrom(...sessionCommands), { minLength: 1, maxLength: 25 }),
  async commands => {
    let stack = []
    for (const command of commands) {
      runSessionCommand(command)
      stack = nextSessions(stack, command)
      assert.equal(recorder.getCurrentSessionId(), stack.at(-1) ?? null)
      assert.equal(recorder.session.running, stack.length > 0)
      assert.equal(await recorder.add('probe', () => true), true)
    }
    for (const name of stack.toReversed()) recorder.session.restore(name)
    await recorder.promise()
    assert.equal(recorder.getCurrentSessionId(), null)
  },
]

export const abandoned = [
  fc.record({ restart: fc.boolean(), nested: fc.boolean(), reject: fc.boolean() }),
  async ({ restart, nested, reject }) => {
    if (nested) recorder.session.start('outer')
    if (restart) recorder.session.start('inner')
    const pending = Promise.withResolvers()
    recorder.add('old', () => pending.promise)
    await turn()
    if (restart) recorder.session.start('inner')
    else recorder.reset()
    const errors = []
    const fresh = Promise.withResolvers()
    recorder.add('fresh', () => fresh.promise)
    await turn()
    recorder.errHandler(error => errors.push(error))
    if (reject) pending.reject(new Error('old'))
    else pending.resolve()
    await turn()
    fresh.resolve()
    await recorder.promise()
    assert.deepEqual(errors, [])
    assert.equal(recorder.isRunning(), true)
    assert.equal(await recorder.add('new', () => 42), 42)
  },
]

export const retries = [
  fc.record({ limit: fc.integer({ max: 3, min: 0 }), failures: fc.nat(5), enabled: fc.boolean() }),
  async ({ limit, failures, enabled }) => {
    const attempts = []
    let calls = 0
    recorder.retry({ retries: limit, beforeRetry: n => attempts.push(n) })
    const task = recorder.add('retry', async () => {
      if (++calls <= failures) throw new Error('failed')
      return 42
    }, false, enabled)
    const budget = enabled ? limit : 0
    if (failures > budget) await assert.rejects(task, /failed/)
    else assert.equal(await task, 42)
    assert.equal(calls, Math.min(budget, failures) + 1)
    assert.deepEqual(attempts, Array.from({ length: calls - 1 }, (_, i) => i + 2))
  },
]

export const timeouts = [
  fc.record({ timeout: fc.integer({ min: 1, max: 100 }), late: fc.boolean(), reject: fc.boolean() }),
  async ({ timeout, late, reject }) => {
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      const pending = Promise.withResolvers()
      const task = recorder.add('timed', () => pending.promise, false, false, timeout)
      const result = task.catch(error => error)
      await clock.tickAsync(late ? timeout : timeout - 1)
      if (reject) pending.reject(new Error('task'))
      else pending.resolve(42)
      const outcome = await result
      if (late) assert(outcome instanceof TimeoutError)
      else if (reject) assert.equal(outcome.message, 'task')
      else assert.equal(outcome, 42)
      assert.equal(clock.countTimers(), 0)
    } finally {
      clock.restore()
    }
  },
]
