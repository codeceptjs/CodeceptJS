import { expect } from 'chai'
import globalRetry from '../../../lib/listener/globalRetry.js'
import Config from '../../../lib/config.js'
import event from '../../../lib/event.js'
import { createTest } from '../../../lib/mocha/test.js'
import { createSuite } from '../../../lib/mocha/suite.js'
import Mocha from 'mocha'

describe('globalRetry listener', () => {
  beforeEach(() => {
    event.cleanDispatcher()
    globalRetry()
  })

  afterEach(() => {
    event.cleanDispatcher()
    Config.reset()
  })

  const retriesFor = retry => {
    Config.create({ retry })
    const suite = createSuite(new Mocha.Suite('', null, true), 'payment')
    const test = createTest('pays @flaky', () => {})
    test.addToSuite(suite)

    event.dispatcher.emit(event.suite.before, suite)
    event.dispatcher.emit(event.test.before, test)

    return [suite.retries(), test.retries()]
  }

  it('should match a Feature and a Scenario by string', () => {
    expect(retriesFor([{ grep: 'payment', Feature: 2 }, { grep: '@flaky', Scenario: 3 }])).to.eql([2, 3])
  })

  it('should match a Feature and a Scenario by regexp', () => {
    expect(retriesFor([{ grep: /payments?/, Feature: 2 }, { grep: /@flaky$/, Scenario: 3 }])).to.eql([2, 3])
  })

  it('should skip a Feature and a Scenario that do not match the regexp', () => {
    expect(retriesFor([{ grep: /^login/, Feature: 2 }, { grep: /@slow/, Scenario: 3 }])).to.eql([-1, -1])
  })
})
