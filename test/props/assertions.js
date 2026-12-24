import assert from 'node:assert/strict'
import * as fc from 'fast-check'
import AssertionFailedError from '../../lib/assert/error.js'
import { equals } from '../../lib/assert/equal.js'
import { empty } from '../../lib/assert/empty.js'
import { truth } from '../../lib/assert/truth.js'
import { includes } from '../../lib/assert/include.js'

const text = fc.oneof(fc.string({ maxLength: 15 }), fc.constantFrom('', "'", '$&', 'a.b', '[x]', '東京', 'a\nb'))
const value = fc.oneof(text, fc.boolean(), fc.integer(), fc.constant(null), fc.constant(undefined), fc.array(text, { maxLength: 4 }))

function check(assertion, args, expected) {
  const pass = expected ? 'assert' : 'negate'
  const fail = expected ? 'negate' : 'assert'
  assertion[pass](...args)
  let first
  assert.throws(
    () => assertion[fail](...args, 'original'),
    error => {
      first = error
      return error instanceof AssertionFailedError
    },
  )
  const message = first.inspect()
  assert(message.includes('original'))
  assert.throws(
    () => assertion[fail](...args, 'second'),
    error => {
      assert.equal(error.inspect(), message.replace('original', 'second'))
      return error instanceof AssertionFailedError
    },
  )
  assert.equal(first.inspect(), message)
  assertion[pass](...args)
  assert.equal(first.inspect(), message)
}

export const assertionReuse = [
  fc.record({ a: text, b: text, same: fc.boolean(), list: fc.array(text, { maxLength: 4 }), v: value }),
  async ({ a, b, same, list, v }) => {
    const actual = same ? a : b
    check(equals('subject'), [a, actual], a === actual)
    check(equals('subject'), [a, v], a === (Array.isArray(v) && !v.length ? '' : v))
    check(includes('subject'), [a, actual], actual.includes(a))
    check(
      includes('subject'),
      [a, list],
      list.some(item => item.includes(a)),
    )
    check(empty('subject'), [v], Array.isArray(v) ? v.length === 0 : !v)
    check(truth('subject'), [v], Array.isArray(v) ? v.some(Boolean) : Boolean(v))
  },
]
