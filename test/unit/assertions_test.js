import { expect } from 'chai'
import assertions, { hopeThat } from '../../lib/assertions.js'
import effects from '../../lib/effects.js'

describe('codeceptjs/assertions', () => {
  it('exports hopeThat of codeceptjs/effects', () => {
    expect(hopeThat).to.equal(effects.hopeThat)
    expect(assertions.hopeThat).to.equal(effects.hopeThat)
  })
})
