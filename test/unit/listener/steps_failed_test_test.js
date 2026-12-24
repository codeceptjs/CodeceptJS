import { expect } from 'chai'
import event from '../../../lib/event.js'
import output from '../../../lib/output.js'
import stepsListener from '../../../lib/listener/steps.js'
import { createTest } from '../../../lib/mocha/test.js'

describe('steps listener, failed tests', () => {
  let level

  beforeEach(() => {
    level = output.level()
    output.level(0)
    event.cleanDispatcher()
    stepsListener()
  })

  afterEach(() => {
    event.cleanDispatcher()
    output.level(level)
  })

  const fail = (...statuses) => {
    const test = createTest('test', () => {})
    event.dispatcher.emit(event.test.started, test)
    statuses.forEach((status, index) => event.dispatcher.emit(event.step.started, { title: `step ${index + 1}`, status }))
    event.dispatcher.emit(event.test.failed, test, new Error('failed'))
    expect(test.state).to.equal('failed')
    return test.steps.map(step => step.title)
  }

  it('should keep the steps when the test fails outside of a step', () => {
    expect(fail('success', 'success')).to.eql(['step 1', 'step 2'])
  })

  it('should cut the steps after the failed one', () => {
    expect(fail('success', 'failed', 'queued')).to.eql(['step 1', 'step 2'])
  })
})
