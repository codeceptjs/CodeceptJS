import { expect } from 'chai'
import WebElement from '../../lib/element/WebElement.js'
import Step from '../../lib/step/helper.js'
import MetaStep from '../../lib/step/meta.js'
import deserializeStep from '../../lib/step/deserialize.js'
import Secret from '../../lib/secret.js'
import store from '../../lib/store.js'
import event from '../../lib/event.js'
import recorder from '../../lib/recorder.js'
import stepsListener from '../../lib/listener/steps.js'
import { isActingStep } from '../../lib/step/acting.js'
import { selectElement, recordStepElement } from '../../lib/helper/extras/elementSelection.js'

const data = {
  tag: 'button',
  role: 'button',
  name: 'Save',
  text: 'Save',
  html: '<button type="submit" class="btn primary" style="color: red">Save</button>',
  attrs: { type: 'submit', class: 'btn primary' },
  visible: true,
  enabled: true,
}

class Puppeteer {
  constructor() {
    this.options = { strict: false }
  }
}

function fakeElement(result = data) {
  const el = {
    calls: [],
    evaluate(fn, ...args) {
      el.calls.push(args)
      if (result instanceof Error) return Promise.reject(result)
      return Promise.resolve(typeof result === 'function' ? result(...args) : { ...result, attrs: { ...result.attrs } })
    },
  }
  return el
}

describe('Step target element', () => {
  describe('WebElement preload', () => {
    it('reads all data in a single evaluate call', async () => {
      const native = fakeElement()
      const el = new WebElement(native, new Puppeteer())
      expect(el.preloaded).to.equal(false)
      expect(el.html).to.equal(undefined)

      const res = await el.preload()

      expect(res).to.equal(el)
      expect(native.calls).to.have.length(1)
      expect(el.preloaded).to.equal(true)
      expect(el.tag).to.equal('button')
      expect(el.role).to.equal('button')
      expect(el.name).to.equal('Save')
      expect(el.text).to.equal('Save')
      expect(el.attrs.type).to.equal('submit')
      expect(el.visible).to.equal(true)
      expect(el.enabled).to.equal(true)
      expect(el.html).to.equal('<button type="submit" class="btn primary">Save</button>')
    })

    it('passes the mask flag to the browser function', async () => {
      const native = fakeElement()
      await new WebElement(native, new Puppeteer()).preload({ maskValue: true })
      expect(native.calls[0]).to.deep.equal([true])
    })

    it('never throws on a detached element', async () => {
      const el = new WebElement(fakeElement(new Error('Node is detached from document')), new Puppeteer())
      await el.preload()
      expect(el.preloaded).to.equal(false)
      expect(el.html).to.equal(undefined)
    })

    it('describe() returns preloaded data without browser calls', async () => {
      const native = fakeElement()
      const el = new WebElement(native, new Puppeteer())
      await el.preload()
      const described = await el.describe()
      expect(native.calls).to.have.length(1)
      expect(described.text).to.equal('Save')
      expect(described.attrs).to.deep.equal({ type: 'submit', class: 'btn primary' })
    })

    it('describe() preloads when not preloaded', async () => {
      const native = fakeElement()
      const el = new WebElement(native, new Puppeteer())
      const described = await el.describe()
      expect(native.calls).to.have.length(1)
      expect(described.tag).to.equal('button')
      expect(el.preloaded).to.equal(true)
    })

    it('describe() returns an empty object when the element cannot be read', async () => {
      const el = new WebElement(fakeElement(new Error('detached')), new Puppeteer())
      expect(await el.describe()).to.deep.equal({})
    })

    it('toJSON() returns preloaded data or a hint', async () => {
      const el = new WebElement(fakeElement(), new Puppeteer())
      expect(el.toJSON()).to.be.a('string')
      await el.preload()
      expect(JSON.parse(JSON.stringify(el))).to.deep.equal({
        tag: 'button',
        role: 'button',
        name: 'Save',
        text: 'Save',
        html: '<button type="submit" class="btn primary">Save</button>',
        attrs: { type: 'submit', class: 'btn primary' },
        visible: true,
        enabled: true,
      })
    })

    it('release() keeps preloaded data and makes live methods throw', async () => {
      const el = new WebElement(fakeElement(), new Puppeteer())
      await el.preload()
      el.release()
      expect(el.released).to.equal(true)
      expect(el.text).to.equal('Save')
      expect(() => el.getNativeElement()).to.throw('Element was released after its step finished')
      let error
      try {
        await el.getText()
      } catch (err) {
        error = err
      }
      expect(error?.message).to.equal('Element was released after its step finished')
    })

    it('fromJSON() builds a released element with the same data', () => {
      const el = WebElement.fromJSON({ ...data, html: '<button>Save</button>' })
      expect(el.preloaded).to.equal(true)
      expect(el.released).to.equal(true)
      expect(el.html).to.equal('<button>Save</button>')
      expect(el.attrs.type).to.equal('submit')
    })
  })

  describe('isActingStep', () => {
    it('treats actions as acting steps', () => {
      for (const name of ['click', 'fillField', 'checkOption', 'selectOption', 'dragAndDrop', 'attachFile', 'pressKey', 'amOnPage']) {
        expect(isActingStep(new Step({}, name)), name).to.equal(true)
      }
    })

    it('excludes see, dontSee, grab and wait steps', () => {
      for (const name of ['see', 'seeElement', 'dontSee', 'dontSeeElement', 'grabTextFrom', 'grabWebElement', 'wait', 'waitForElement']) {
        expect(isActingStep(new Step({}, name)), name).to.equal(false)
      }
    })

    it('excludes meta steps and missing steps', () => {
      expect(isActingStep(new MetaStep('I', 'login'))).to.equal(false)
      expect(isActingStep(null)).to.equal(false)
    })
  })

  describe('recordStepElement', () => {
    let step

    beforeEach(() => {
      step = new Step({}, 'click')
      step.setArguments(['Save'])
      store.currentStep = step
      store.saveStepTargetElement = false
    })

    afterEach(() => {
      store.currentStep = null
      store.saveStepTargetElement = false
    })

    it('records the element without browser calls when describe mode is off', async () => {
      const native = fakeElement()
      const el = await recordStepElement(native, new Puppeteer())
      expect(el).to.be.instanceOf(WebElement)
      expect(step.element).to.equal(el)
      expect(step.elements).to.deep.equal([el])
      expect(el.getNativeElement()).to.equal(native)
      expect(native.calls).to.have.length(0)
      expect(el.preloaded).to.equal(false)
    })

    it('preloads the element when describe mode is on', async () => {
      store.saveStepTargetElement = true
      const native = fakeElement()
      await recordStepElement(native, new Puppeteer())
      expect(native.calls).to.deep.equal([[false]])
      expect(step.element.preloaded).to.equal(true)
      expect(step.element.html).to.equal('<button type="submit" class="btn primary">Save</button>')
    })

    it('masks the value when the step has a secret argument', async () => {
      store.saveStepTargetElement = true
      step = new Step({}, 'fillField')
      step.setArguments(['password', new Secret('hunter2')])
      store.currentStep = step
      const native = fakeElement(maskValue => ({ ...data, tag: 'input', attrs: { value: maskValue ? '*****' : 'hunter2' } }))
      await recordStepElement(native, new Puppeteer())
      expect(native.calls).to.deep.equal([[true]])
      expect(step.element.attrs.value).to.equal('*****')
    })

    it('records nothing without a current step', async () => {
      store.currentStep = null
      expect(await recordStepElement(fakeElement(), new Puppeteer())).to.equal(null)
    })

    it('records nothing for non-acting steps', async () => {
      for (const name of ['seeElement', 'dontSeeElement', 'grabTextFrom', 'waitForElement']) {
        const nonActing = new Step({}, name)
        store.currentStep = nonActing
        await recordStepElement(fakeElement(), new Puppeteer())
        expect(nonActing.element, name).to.equal(null)
        expect(nonActing.elements, name).to.deep.equal([])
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
      const second = await recordStepElement(native, new Puppeteer())
      expect(second).to.equal(first)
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
      step.element.release()
      const native = fakeElement()
      await recordStepElement(native, new Puppeteer())
      expect(step.elements).to.have.length(1)
      expect(step.element.getNativeElement()).to.equal(native)
    })

    it('selectElement() records the element it returns', async () => {
      step.opts = { elementIndex: 2 }
      const els = [fakeElement(), fakeElement(), fakeElement()]
      const el = await selectElement(els, 'button', new Puppeteer())
      expect(el).to.equal(els[1])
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

    it('releases elements when the step finishes', async () => {
      const step = new Step({}, 'click')
      event.emit(event.step.started, step)
      const native = fakeElement()
      await recordStepElement(native, new Puppeteer())
      expect(step.element.getNativeElement()).to.equal(native)

      event.emit(event.step.finished, step)

      expect(step.element.released).to.equal(true)
      expect(() => step.element.getNativeElement()).to.throw('Element was released after its step finished')
    })
  })

  describe('serialization', () => {
    afterEach(() => {
      store.currentStep = null
      store.saveStepTargetElement = false
    })

    it('simplify() + deserialize keep the preloaded element', async () => {
      const step = new Step({}, 'click')
      step.setArguments(['Save'])
      store.currentStep = step
      store.saveStepTargetElement = true
      await recordStepElement(fakeElement(), new Puppeteer())

      const restored = deserializeStep(structuredClone(step.simplify()))

      expect(restored.element).to.be.instanceOf(WebElement)
      expect(restored.element.released).to.equal(true)
      expect(restored.element.html).to.equal('<button type="submit" class="btn primary">Save</button>')
      expect(restored.element.text).to.equal('Save')
      expect(restored.elements).to.deep.equal([restored.element])
    })

    it('simplify() skips elements that were not preloaded', async () => {
      const step = new Step({}, 'click')
      store.currentStep = step
      await recordStepElement(fakeElement(), new Puppeteer())
      expect(step.simplify()).not.to.have.property('element')
      expect(deserializeStep(structuredClone(step.simplify())).element).to.equal(null)
    })
  })
})
