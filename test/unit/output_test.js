import { expect } from 'chai'
import sinonChai from 'sinon-chai'
import sinon from 'sinon'
import originalOutput from '../../lib/output.js'

import('chai').then(chai => {
  chai.use(sinonChai)
})

let output

describe('Output', () => {
  beforeEach(() => {
    sinon.spy(console, 'log')
    output = originalOutput
  })

  it('should allow the output level to be set', () => {
    const expectedLevel = 2
    output.level(expectedLevel)
    expect(output.level()).to.equal(expectedLevel)
  })

  it('should allow the process to be set', () => {
    const expectedProcess = {
      profile: 'firefox',
    }

    output.process(expectedProcess)
    // The new format includes "Worker" prefix and cyan color
    expect(output.process()).to.contain('[Worker')
    expect(output.process()).to.contain(']')
  })

  it('should allow debug messages when output level >= 2', () => {
    const debugMsg = 'Dear Henrietta'

    output.level(0)
    output.debug(debugMsg)
    expect(console.log).not.to.be.called

    output.level(1)
    output.debug(debugMsg)
    expect(console.log).not.to.be.called

    output.level(2)
    output.debug(debugMsg)
    expect(console.log).to.have.been.called

    output.level(3)
    output.debug(debugMsg)
    expect(console.log).to.have.been.calledTwice
  })

  it('should not throwing error when using non predefined system color for say function', () => {
    const debugMsg = 'Dear Henrietta'

    output.say(debugMsg, 'orange')
    expect(console.log).to.have.been.called
  })

  it('should not throw when maskSensitiveData is enabled and non-string or empty values are logged', () => {
    const originalMaskConfig = global.maskSensitiveData
    global.maskSensitiveData = true
    try {
      expect(() => {
        output.debug(undefined)
        output.debug('')
        output.log(null)
        output.log('   ')
        output.error(new Error('test error'))
        output.success(123)
      }).to.not.throw()
    } finally {
      global.maskSensitiveData = originalMaskConfig
    }
  })

  afterEach(() => {
    console.log.restore()
  })
})
