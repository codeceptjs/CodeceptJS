import { expect } from 'chai'
import stepTimeout from '../../../lib/plugin/stepTimeout.js'
import event from '../../../lib/event.js'

describe('stepTimeout', () => {
  beforeEach(() => {
    event.cleanDispatcher()
    stepTimeout({ timeout: 10, noTimeoutSteps: ['amOnPage', 'wait*'], customTimeoutSteps: [['see', 1], ['grab*', 2], [/^send/, 3]] })
  })

  afterEach(() => event.cleanDispatcher())

  const timeoutOf = title => {
    let timeout
    event.dispatcher.emit(event.step.before, { title, setTimeout: value => (timeout = value) })
    return timeout
  }

  it('should apply a rule without a wildcard to the step with this name only', () => {
    expect(timeoutOf('see')).to.equal(1000)
    for (const title of ['seeElement', 'selectOption']) expect(timeoutOf(title), title).to.equal(10000)
    expect(timeoutOf('amOnPage')).to.equal(0)
    expect(timeoutOf('amOnPageObject')).to.equal(10000)
  })

  it('should apply a rule with a wildcard to the steps that start with it', () => {
    expect(timeoutOf('grabTextFrom')).to.equal(2000)
    expect(timeoutOf('waitForElement')).to.equal(0)
    expect(timeoutOf('click')).to.equal(10000)
  })

  it('should apply a regular expression', () => {
    expect(timeoutOf('sendPostRequest')).to.equal(3000)
  })
})
