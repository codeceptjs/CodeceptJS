import { expect } from 'chai'
import sinon from 'sinon'
import Appium from '../../../lib/helper/Appium.js'

describe('Appium touch actions', () => {
  let app

  beforeEach(() => {
    app = new Appium({ platform: 'Android', desiredCapabilities: { platformName: 'Android' } })
    app.browser = {
      $: sinon.stub().resolves({ elementId: 'el1' }),
      getElementRect: sinon.stub().resolves({ x: 10, y: 20, width: 100, height: 50 }),
      performActions: sinon.stub().resolves(),
      execute: sinon.stub().resolves(),
    }
  })

  const performed = () => {
    const [{ type, parameters, actions }] = app.browser.performActions.firstCall.args[0]
    expect(type).to.equal('pointer')
    expect(parameters).to.eql({ pointerType: 'touch' })
    return actions.map(({ type, x, y, duration }) => (type === 'pointerMove' ? [type, x, y] : type === 'pause' ? [type, duration] : [type]))
  }

  it('should tap the center of an element', async () => {
    await app.makeTouchAction('~button', 'tap')
    expect(app.browser.getElementRect.calledWith('el1')).to.be.true
    expect(performed()).to.eql([['pointerMove', 60, 45], ['pointerDown'], ['pause', 100], ['pointerUp']])
  })

  it('should lift the finger after a long press', async () => {
    await app.makeTouchAction('~button', 'longPress')
    expect(performed()).to.eql([['pointerMove', 60, 45], ['pointerDown'], ['pause', 1000], ['pointerUp']])
  })

  it('should perform a chain of actions', async () => {
    await app.touchPerform([{ action: 'press', options: { x: 100, y: 200 } }, { action: 'wait', options: { ms: 300 } }, { action: 'moveTo', options: { x: 10, y: 20 } }, { action: 'release' }])
    expect(performed()).to.eql([['pointerMove', 100, 200], ['pointerDown'], ['pause', 300], ['pointerMove', 10, 20], ['pointerUp']])
  })

  it('should tap several times with an offset inside an element', async () => {
    await app.touchPerform([{ action: 'tap', options: { element: 'el1', x: 5, y: 6, count: 2 } }])
    const tap = [['pointerMove', 15, 26], ['pointerDown'], ['pause', 100], ['pointerUp']]
    expect(performed()).to.eql([...tap, ...tap])
  })

  it('should fail on an unknown action', async () => {
    let err
    await app.makeTouchAction('~button', 'shake').catch(e => (err = e))
    expect(err.message).to.include('Touch action "shake" is not supported')
    expect(app.browser.performActions.called).to.be.false
  })

  it('should fail when an element is not found', async () => {
    app.browser.$.resolves({})
    let err
    await app.makeTouchAction('~button', 'tap').catch(e => (err = e))
    expect(err.message).to.include('~button')
    expect(app.browser.performActions.called).to.be.false
  })

  it('should start an activity', async () => {
    await app.startActivity('io.app', '.Main')
    expect(app.browser.execute.calledWith('mobile: startActivity', { component: 'io.app/.Main' })).to.be.true
  })
})
