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
})
