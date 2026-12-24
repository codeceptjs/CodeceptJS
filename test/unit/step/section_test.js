import { expect } from 'chai'
import event from '../../../lib/event.js'
import steps, { EndSection, Section } from '../../../lib/steps.js'

describe('Section', () => {
  beforeEach(() => event.cleanDispatcher())
  afterEach(() => {
    EndSection()
    event.cleanDispatcher()
  })

  const listeners = () => [event.step.before, event.test.finished].map(name => event.dispatcher.listenerCount(name))

  const run = title => {
    const step = { title }
    event.dispatcher.emit(event.step.before, step)
    return step.metaStep?.title
  }

  it('should put steps in the current section', () => {
    Section('Login')
    expect(run('click')).to.equal('Login')
    Section('Checkout')
    expect(run('click')).to.equal('Checkout')
    EndSection()
    expect(run('click')).to.equal(undefined)
  })

  it('should not leave listeners after a section', () => {
    for (let i = 0; i < 20; i++) steps.Given()
    expect(listeners()).to.eql([1, 1])
    EndSection()
    expect(listeners()).to.eql([0, 0])
  })

  it('should end with the test', () => {
    Section('Login')
    event.dispatcher.emit(event.test.finished, {})
    expect(run('click')).to.equal(undefined)
    expect(listeners()).to.eql([0, 0])
  })

  it('should not fail to end a section when there is none', () => {
    expect(() => EndSection()).to.not.throw()
    expect(() => Section()).to.not.throw()
  })
})
