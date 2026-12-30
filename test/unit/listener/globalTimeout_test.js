import { expect } from 'chai'
import sinon from 'sinon'
import globalTimeout from '../../../lib/listener/globalTimeout.js'
import Config from '../../../lib/config.js'
import event from '../../../lib/event.js'
import output from '../../../lib/output.js'
import store from '../../../lib/store.js'

describe('globalTimeout listener', () => {
  let timeouts

  beforeEach(() => {
    timeouts = store.timeouts
    store.timeouts = true
    event.cleanDispatcher()
    globalTimeout()
  })

  afterEach(() => {
    sinon.restore()
    event.cleanDispatcher()
    Config.reset()
    store.timeouts = timeouts
  })

  it('should not print the timeout config for each test', () => {
    const log = sinon.stub(console, 'log')
    const debug = sinon.stub(output, 'debug')
    Config.create({ timeout: [{ Scenario: 10 }, { grep: 'slow', Scenario: 50 }] })

    event.dispatcher.emit(event.test.before, { title: 'a slow test' })
    const printed = log.args
    log.restore()

    expect(printed).to.eql([])
    expect(debug.args).to.eql([['Test Timeout: 50s']])
  })

  describe('timeout config as an array', () => {
    const testTimeout = (suiteTitle, title) => {
      const debug = sinon.stub(output, 'debug')
      event.dispatcher.emit(event.suite.before, { title: suiteTitle })
      event.dispatcher.emit(event.test.before, { title })
      debug.restore()
      return debug.args.flat()
    }

    beforeEach(() => {
      Config.create({
        timeout: [10, { grep: /@slow/, Feature: 60 }, { grep: /critical/, Scenario: 30 }],
      })
    })

    it('should use the number as the default timeout', () => {
      Config.create({ timeout: [10, { grep: '@slow', Feature: 60 }] })
      expect(testTimeout('users', 'create')).to.eql(['Test Timeout: 10s'])
    })

    it('should match a Feature by regexp', () => {
      expect(testTimeout('users @slow', 'create')).to.eql(['Test Timeout: 60s'])
    })

    it('should not depend on the position of the number or on the g flag', () => {
      Config.create({ timeout: [{ grep: /@slow/g, Feature: 60 }, { grep: /critical/g, Scenario: 30 }, 10] })
      const timeouts = [
        ['users @slow', 'create'],
        ['users @slow', 'critical path'],
        ['users', 'critical path'],
        ['users', 'create'],
      ]
      expect(timeouts.flatMap(([suite, test]) => testTimeout(suite, test))).to.eql(['60s', '30s', '30s', '10s'].map(s => `Test Timeout: ${s}`))
    })

    it('should match a Scenario by regexp', () => {
      expect(testTimeout('users', 'critical path')).to.eql(['Test Timeout: 30s'])
    })
  })
})
