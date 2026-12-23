import { setImmediate as turn } from 'node:timers/promises'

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
