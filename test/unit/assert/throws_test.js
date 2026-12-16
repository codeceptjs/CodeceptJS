import { expect } from 'chai'

import errorThrown from '../../../lib/assert/throws.js'

class CustomError extends Error {}

describe('errorThrown', () => {
  it('should accept the expected error class', () => {
    expect(errorThrown(new Error('boom'), new Error())).to.equal(null)
  })

  it('should accept a subclass of the expected error class', () => {
    expect(errorThrown(new CustomError('boom'), new Error())).to.equal(null)
  })

  it('should reject a different error class', () => {
    expect(() => errorThrown(new Error('boom'), new TypeError())).to.throw('Expected TypeError error to be thrown')
  })

  it('should compare the message of the expected error', () => {
    expect(errorThrown(new Error('boom'), new Error('boom'))).to.equal(null)
    expect(errorThrown(new TypeError('boom'), new TypeError('boom'))).to.equal(null)
    expect(() => errorThrown(new Error('boom'), new Error('bang'))).to.throw('with message bang')
  })

  it('should compare a string with the error message', () => {
    expect(errorThrown(new Error('boom'), 'boom')).to.equal(null)
    expect(errorThrown(new Error('boom'), 'Error: boom')).to.equal(null)
    expect(() => errorThrown(new Error('boom'), 'bang')).to.throw('with message bang')
  })

  it('should compare messages', () => {
    expect(errorThrown(new Error('boom'), /boom/)).to.equal(null)
    expect(() => errorThrown(new Error('boom'), /bang/)).to.throw('matching /bang/')
  })
})
