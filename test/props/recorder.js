import assert from 'node:assert/strict'
import { setImmediate as turn } from 'node:timers/promises'
import * as fc from 'fast-check'
import sinon from 'sinon'
import recorder from '../../lib/recorder.js'
import { TimeoutError } from '../../lib/timeout.js'

export const ordering = [
  fc.array(fc.constantFrom('sync', 'async', 'throw', 'reject', 'recover'), { minLength: 1, maxLength: 30 }),
  async commands => {
    const expected = []
    const actual = []
    let failed
    commands.forEach((command, id) => {
      if (command === 'recover') {
        if (failed) expected.push(failed)
        failed = undefined
        recorder.catchWithoutStop(error => actual.push(error.message))
        return
      }
      const error = new Error('failure ' + id)
      if (!failed) {
        expected.push(id)
        if (command === 'throw' || command === 'reject') failed = error.message
      }
      recorder.add(String(id), () => {
        actual.push(id)
        if (command === 'throw') throw error
        if (command === 'reject') return Promise.reject(error)
        if (command === 'async') return turn()
      })
    })
    if (failed) expected.push(failed)
    await recorder.catch(error => actual.push(error.message))
    assert.deepEqual(actual, expected)
    assert.equal(recorder.isRunning(), !failed)
  },
]

export const sessions = [
  fc.array(fc.constantFrom('a', 'b', 'c', 'restore', 'reset'), { minLength: 1, maxLength: 25 }),
  async commands => {
    const stack = []
    for (const command of commands) {
      if (command === 'reset') {
        recorder.reset()
        stack.length = 0
      } else if (command === 'restore') {
        if (stack.length) recorder.session.restore(stack.pop())
      } else {
        recorder.session.start(command)
        if (stack.at(-1) !== command) stack.push(command)
      }
      assert.equal(recorder.getCurrentSessionId(), stack.at(-1) ?? null)
      assert.equal(recorder.session.running, stack.length > 0)
      assert.equal(await recorder.add('probe', () => true), true)
    }
    while (stack.length) recorder.session.restore(stack.pop())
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
