import assert from 'node:assert/strict'
import { setImmediate as turn } from 'node:timers/promises'
import * as fc from 'fast-check'
import { tryTo, hopeThat, retryTo, isEffectActive } from '../../lib/effects.js'
import recorder from '../../lib/recorder.js'
import event from '../../lib/event.js'
import store from '../../lib/store.js'

const mode = fc.constantFrom('throw', 'reject', 'queued', 'awaited')

function action(kind, fail, error) {
  const step = () => {
    if (fail) throw error
  }
  switch (kind) {
    case 'throw':
      return step()
    case 'reject':
      return turn().then(step)
    case 'awaited':
      return recorder.add('inner', step)
    case 'queued':
      recorder.add('inner', step)
  }
}

export const effects = [
  fc.record({ kind: mode, fail: fc.boolean(), soft: fc.boolean(), nested: fc.boolean(), same: fc.boolean(), auto: fc.boolean() }),
  async ({ kind, fail, soft, nested, same, auto }) => {
    const previous = store.autoRetries
    const baseline = event.dispatcher.listenerCount(event.test.finished)
    event.dispatcher.emit(event.test.before, {})
    store.autoRetries = auto
    recorder.session.start('parent')
    const error = new Error('effect')
    const test = {}
    try {
      const inner = soft ? hopeThat : tryTo
      const outer = same ? inner : soft ? tryTo : hopeThat
      let outcome
      let parentActive
      const run = async () => {
        outcome = await inner(() => action(kind, fail, error))
        parentActive = outer === hopeThat ? store.hopeThat : isEffectActive()
      }
      if (nested) assert.equal(await outer(run), true)
      else await run()
      if (nested) assert.equal(parentActive, true)
      assert.equal(outcome, !fail)
      assert.equal(isEffectActive(), false)
      assert.equal(store.autoRetries, auto)
      assert(!store.hopeThat)
      assert.equal(recorder.getCurrentSessionId(), 'parent')
      assert.equal(await recorder.add('control', () => 42), 42)
      event.dispatcher.emit(event.test.finished, test)
      assert.equal(test.notes?.length ?? 0, Number(soft && fail))
      assert.equal(event.dispatcher.listenerCount(event.test.finished), baseline)
    } finally {
      event.dispatcher.emit(event.test.finished, test)
      store.autoRetries = previous
    }
  },
]

export const retryEffect = [
  fc.record({ kind: mode, limit: fc.integer({ min: 1, max: 4 }), failures: fc.nat(5) }),
  async ({ kind, limit, failures }) => {
    event.dispatcher.emit(event.test.before, {})
    recorder.session.start('parent')
    const attempts = []
    const errors = []
    const result = retryTo(n => {
      attempts.push([n, isEffectActive()])
      const error = new Error('attempt ' + n)
      errors.push(error)
      return action(kind, n <= failures, error)
    }, limit, 0)
    if (failures >= limit) {
      await assert.rejects(result, err => err === errors.at(-1))
      await turn()
      await assert.rejects(recorder.promise(), err => err === errors.at(-1))
    } else {
      await result
      assert.equal(await recorder.add('control', () => 42), 42)
    }
    const count = Math.min(failures + 1, limit)
    assert.deepEqual(attempts, Array.from({ length: count }, (_, i) => [i + 1, i + 1 < limit]))
    assert.equal(isEffectActive(), false)
    assert.equal(recorder.getCurrentSessionId(), 'parent')
  },
]
