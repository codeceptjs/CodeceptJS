import { expect } from 'chai'

import { Assertion, urlEquals } from '../../../lib/assert/equal.js'
import AssertionError from '../../../lib/assert/error.js'

let equal

describe('equal assertion', () => {
  beforeEach(() => {
    equal = new Assertion({ jar: 'contents of webpage' })
  })

  it('should check for equality', () => {
    equal.assert('hello', 'hello')
    expect(() => equal.negate('hello', 'hello')).to.throw(AssertionError)
  })

  it('should check for something not to be equal', () => {
    equal.negate('hello', 'hi')
    expect(() => equal.assert('hello', 'hi')).to.throw(AssertionError)
  })

  it('should provide nice assert error message', () => {
    equal.params.expected = 'hello'
    equal.params.actual = 'hi'
    const err = equal.getFailedAssertion()
    expect(err.inspect()).to.equal('expected contents of webpage "hello" to equal "hi"')
  })

  it('should provide nice negate error message', () => {
    equal.params.expected = 'hello'
    equal.params.actual = 'hello'
    const err = equal.getFailedNegation()
    expect(err.inspect()).to.equal('expected contents of webpage "hello" not to equal "hello"')
  })

  describe('urlEquals', () => {
    it('should compare a path with the url after the base url', () => {
      urlEquals('http://localhost:8000').assert('/info', 'http://localhost:8000/info')
      expect(() => urlEquals('http://localhost:8000').assert('/form', 'http://localhost:8000/info')).to.throw(AssertionError)
    })

    it('should ignore the trailing slash of the base url', () => {
      urlEquals('http://localhost:8000/').assert('/info', 'http://localhost:8000/info')
      urlEquals('http://localhost:8000/').assert('/', 'http://localhost:8000/')
      urlEquals('http://localhost:8000/app/').assert('/info', 'http://localhost:8000/app/info')
      urlEquals('http://localhost:8000/').negate('/form', 'http://localhost:8000/info')
      expect(() => urlEquals('http://localhost:8000/').negate('/info', 'http://localhost:8000/info')).to.throw(AssertionError)
    })

    it('should compare a full url with the whole url', () => {
      urlEquals('http://localhost:8000/').assert('http://localhost:8000/info', 'http://localhost:8000/info')
    })
  })
})
