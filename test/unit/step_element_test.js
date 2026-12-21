import { expect } from 'chai'
import sinon from 'sinon'
import WebElement from '../../lib/element/WebElement.js'
import Step from '../../lib/step/helper.js'
import deserializeStep from '../../lib/step/deserialize.js'
import store from '../../lib/store.js'
import event from '../../lib/event.js'
import recorder from '../../lib/recorder.js'
import output from '../../lib/output.js'
import stepsListener from '../../lib/listener/steps.js'
import { selectElement, recordStepElement } from '../../lib/helper/extras/elementSelection.js'

class Puppeteer {
  constructor() {
    this.options = { strict: false }
  }
}

function fakeElement({ fail = false, html, attrs } = {}) {
  const dom = {
    textContent: 'Save',
    outerHTML: html ?? '<button type="submit" class="primary">Save</button>',
    disabled: false,
    getAttribute: name => (attrs ?? { type: 'submit', class: 'primary' })[name] ?? null,
  }
  const el = {
    calls: 0,
    evaluate(fn, ...args) {
      el.calls++
      if (fail) return Promise.reject(new Error('Node is detached from document'))
      return Promise.resolve(fn(dom, ...args))
    },
  }
  return el
}

describe('Step target element', () => {
  describe('WebElement preload', () => {
    it('stores describe() data as plain properties', async () => {
      const el = new WebElement(fakeElement(), new Puppeteer())
      expect(el.preloaded).to.equal(false)

      expect(await el.preload()).to.equal(el)

      expect(el.preloaded).to.equal(true)
      expect(el.text).to.equal('Save')
      expect(el.html).to.include('Save')
      expect(el.attrs).to.deep.equal({ type: 'submit', class: 'primary' })
      expect(el.enabled).to.equal(true)
    })

    it('describe() returns preloaded data without browser calls', async () => {
      const native = fakeElement()
      const el = new WebElement(native, new Puppeteer())
      await el.preload()
      const calls = native.calls
      const described = await el.describe()
      expect(native.calls).to.equal(calls)
      expect(described.text).to.equal('Save')
    })

    it('never throws when the element cannot be read', async () => {
      const el = new WebElement(fakeElement({ fail: true }), new Puppeteer())
      await el.preload()
      expect(el.text).to.equal(undefined)
      expect(el.html).to.equal(undefined)
    })

    it('hides the value of a password input', async () => {
      const el = new WebElement(fakeElement({ html: '<input type="password" name="pwd" value="s3cret" id="pwd">', attrs: { type: 'password', name: 'pwd', value: 's3cret', id: 'pwd' } }), new Puppeteer())
      await el.preload()
      expect(el.html).to.equal('<input type="password" name="pwd" id="pwd">')
      expect(el.attrs).to.deep.equal({ type: 'password', name: 'pwd', id: 'pwd' })
    })

    it('toJSON() returns preloaded data or a hint', async () => {
      const el = new WebElement(fakeElement(), new Puppeteer())
      expect(el.toJSON()).to.be.a('string')
      await el.preload()
      const json = JSON.parse(JSON.stringify(el))
      expect(json.text).to.equal('Save')
      expect(json.attrs).to.deep.equal({ type: 'submit', class: 'primary' })
    })

    it('detach() keeps preloaded data and makes live methods throw', async () => {
      const el = new WebElement(fakeElement(), new Puppeteer())
      await el.preload()
      el.detach()
      expect(el.detached).to.equal(true)
      expect(el.text).to.equal('Save')
      expect(() => el.getNativeElement()).to.throw('Element was detached after its step finished')
    })
  })

  describe('recordStepElement', () => {
    let step

    beforeEach(() => {
      step = new Step({}, 'click')
      step.setArguments(['Save'])
      store.currentStep = step
      store.saveStepTargetElement = false
      store.debugMode = false
    })

    afterEach(() => {
      store.currentStep = null
      store.saveStepTargetElement = false
      store.debugMode = false
    })

    it('records the element without browser calls when saving is off', async () => {
      const native = fakeElement()
      const el = await recordStepElement(native, new Puppeteer())
      expect(el).to.be.instanceOf(WebElement)
      expect(step.element).to.equal(el)
      expect(step.elements).to.deep.equal([el])
      expect(native.calls).to.equal(0)
      expect(el.preloaded).to.equal(false)
    })

    it('preloads the element when saving is on', async () => {
      store.saveStepTargetElement = true
      await recordStepElement(fakeElement(), new Puppeteer())
      expect(step.element.preloaded).to.equal(true)
      expect(step.element.text).to.equal('Save')
    })

    it('preloads the element in debug mode', async () => {
      store.debugMode = true
      await recordStepElement(fakeElement(), new Puppeteer())
      expect(step.element.preloaded).to.equal(true)
    })

    it('prints the target element in debug mode without the password value', async () => {
      store.debugMode = true
      const printed = sinon.stub(output, 'print')
      await recordStepElement(fakeElement({ html: '<input type="password" name="pwd" value="s3cret">', attrs: { type: 'password', name: 'pwd', value: 's3cret' } }), new Puppeteer())
      printed.restore()
      expect(printed.calledOnce).to.equal(true)
      const line = printed.firstCall.args.join(' ')
      expect(line).to.include('↳ <input type="password" name="pwd">')
      expect(line).to.not.include('s3cret')
    })

    it('records nothing without a current step', async () => {
      store.currentStep = null
      expect(await recordStepElement(fakeElement(), new Puppeteer())).to.equal(null)
    })

    it('records nothing for see, dontSee, grab and wait steps', async () => {
      for (const name of ['seeElement', 'dontSeeElement', 'grabTextFrom', 'waitForElement']) {
        const nonActing = new Step({}, name)
        store.currentStep = nonActing
        await recordStepElement(fakeElement(), new Puppeteer())
        expect(nonActing.element, name).to.equal(null)
      }
    })

    it('records nothing for helpers without DOM', async () => {
      const helper = new Puppeteer()
      helper.isWeb = false
      await recordStepElement(fakeElement(), helper)
      expect(step.element).to.equal(null)
    })

    it('records each element once', async () => {
      const native = fakeElement()
      const first = await recordStepElement(native, new Puppeteer())
      expect(await recordStepElement(native, new Puppeteer())).to.equal(first)
      expect(step.elements).to.have.length(1)
    })

    it('records source and target of dragAndDrop', async () => {
      step = new Step({}, 'dragAndDrop')
      store.currentStep = step
      const source = fakeElement()
      const target = fakeElement()
      await recordStepElement(source, new Puppeteer())
      await recordStepElement(target, new Puppeteer())
      expect(step.elements.map(el => el.getNativeElement())).to.deep.equal([source, target])
      expect(step.element.getNativeElement()).to.equal(source)
    })

    it('starts over when a retried step records again', async () => {
      await recordStepElement(fakeElement(), new Puppeteer())
      step.element.detach()
      const native = fakeElement()
      await recordStepElement(native, new Puppeteer())
      expect(step.elements).to.have.length(1)
      expect(step.element.getNativeElement()).to.equal(native)
    })

    it('selectElement() records the element it returns', async () => {
      step.opts = { elementIndex: 2 }
      const els = [fakeElement(), fakeElement(), fakeElement()]
      expect(await selectElement(els, 'button', new Puppeteer())).to.equal(els[1])
      expect(step.element.getNativeElement()).to.equal(els[1])
    })
  })

  describe('lifetime', () => {
    beforeEach(() => {
      recorder.reset()
      event.cleanDispatcher()
      stepsListener()
    })

    afterEach(() => {
      event.cleanDispatcher()
      recorder.reset()
      store.currentStep = null
    })

    it('detaches elements when the step finishes', async () => {
      const step = new Step({}, 'click')
      event.emit(event.step.started, step)
      await recordStepElement(fakeElement(), new Puppeteer())
      event.emit(event.step.finished, step)
      expect(step.element.detached).to.equal(true)
    })
  })

  describe('serialization', () => {
    afterEach(() => {
      store.currentStep = null
      store.saveStepTargetElement = false
    })

    it('simplify() + deserialize keep the preloaded data', async () => {
      const step = new Step({}, 'click')
      store.currentStep = step
      store.saveStepTargetElement = true
      await recordStepElement(fakeElement(), new Puppeteer())

      const restored = deserializeStep(structuredClone(step.simplify()))

      expect(restored.element.text).to.equal('Save')
      expect(restored.elements).to.deep.equal([restored.element])
    })

    it('simplify() skips elements that were not preloaded', async () => {
      const step = new Step({}, 'click')
      store.currentStep = step
      await recordStepElement(fakeElement(), new Puppeteer())
      expect(step.simplify()).not.to.have.property('element')
    })
  })
})
