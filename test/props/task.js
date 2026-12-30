import { EventEmitter } from 'node:events'
import { setImmediate as turn } from 'node:timers/promises'
import event from '../../lib/event.js'
import store from '../../lib/store.js'

export function runTask(kind, error, value) {
  switch (kind) {
    case 'sync':
      return value
    case 'async':
      return turn(value)
    case 'throw':
      throw error
    case 'reject':
      return Promise.reject(error)
    default:
      throw new Error('Unknown task kind ' + kind)
  }
}

// Keep process-wide plugin subscriptions intact while testing dispatcher cleanup.
export function isolated(check) {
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
