import assert from 'assert'
import { expect } from 'chai'
import els from '../../lib/els.js'
import recorder from '../../lib/recorder.js'
import Container from '../../lib/container.js'
import Locator from '../../lib/locator.js'
import StepConfig from '../../lib/step/config.js'
import event from '../../lib/event.js'
import WebElement from '../../lib/element/WebElement.js'

// Import Helper from @codeceptjs/helper directly for tests
import Helper from '@codeceptjs/helper'

class TestHelper extends Helper {
  constructor() {
    super()
    this.elements = []
  }

  async _locate(locator) {
    return this.elements
  }

  _detectHelperType() {
    return 'test'
  }
}

describe('els', function () {
  let helper

  beforeEach(async () => {
    helper = new TestHelper()
    Container.clear()
    Container.append({
      helpers: {
        test: helper,
      },
    })
    recorder.reset()
    await new Promise(resolve => setTimeout(resolve))
    recorder.start()
  })

  describe('#element', () => {
    it('should execute function on first found element', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }, { id: 'el3' }]
      let elementUsed

      await els.element('my test', '.selector', async el => {
        elementUsed = el
      })

      if (elementUsed) {
        assert.equal(elementUsed.getNativeElement().id, 'el1')
      }
    })

    it('should work without purpose parameter', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }]
      let elementUsed

      await els.element('.selector', async el => {
        elementUsed = el
      })

      if (elementUsed) {
        assert.equal(elementUsed.getNativeElement().id, 'el1')
      }
    })

    it('should accept a function that is not async', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }]

      const id = await els.element('.selector', el => el.getNativeElement().id)
      const promised = await els.element('.selector', el => Promise.resolve(el.getNativeElement().id))

      assert.equal(id, 'el1')
      assert.equal(promised, 'el1')
    })

    it('should throw error when no function is passed', () => {
      assert.throws(() => els.element('.selector', 'not a function'), /Function should be passed into each element/)
    })

    it('should throw error when no helper with _locate available', async () => {
      Container.clear()
      try {
        await els.element('.selector', async () => {})
        throw new Error('should have thrown error')
      } catch (e) {
        expect(e.message).to.include('No helper enabled with _locate method')
      }
    })

    it('should fail on timeout if timeout is set', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }]
      try {
        await els.element(
          '.selector',
          async () => {
            await new Promise(resolve => setTimeout(resolve, 1000))
          },
          new StepConfig().timeout(0.01),
        )
        throw new Error('should have thrown error')
      } catch (e) {
        recorder.catch()
        expect(e.message).to.include('was interrupted on timeout 10ms')
      }
    })

    it('should retry until timeout when retries are set', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }]
      let attempts = 0
      await els.element(
        '.selector',
        async el => {
          attempts++
          if (attempts < 2) {
            throw new Error('keep retrying')
          }
          return el.getNativeElement().id
        },
        new StepConfig().retry(2),
      )

      await recorder.promise()
      expect(attempts).to.be.at.least(2)
      expect(helper.elements[0].id).to.equal('el1')
    })
  })

  describe('when no elements are found', () => {
    for (const name of ['element', 'expectElement']) {
      it(`${name} should fail with the locator and not call the function`, async () => {
        helper.elements = []
        let called = false
        let error

        await recorder.add(() => {})
        await Promise.resolve(
          els[name]('.missing', () => {
            called = true
            return true
          }),
        ).catch(err => (error = err))
        await recorder.promise().catch(err => (error = error || err))

        expect(called).to.equal(false)
        expect(error.message).to.include('".missing" was not found')
      })
    }
  })

  describe('#eachElement', () => {
    it('should execute function on each element', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }, { id: 'el3' }]
      const usedElements = []

      await els.eachElement('.selector', async el => {
        usedElements.push(el.getNativeElement().id)
      })

      assert.deepEqual(usedElements, ['el1', 'el2', 'el3'])
    })

    it('should accept a function that is not async', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }]
      const usedElements = []

      await els.eachElement('.selector', el => {
        usedElements.push(el.getNativeElement().id)
      })

      assert.deepEqual(usedElements, ['el1', 'el2'])
    })

    it('should provide index as second parameter', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }]
      const indices = []

      await els.eachElement('.selector', async (el, i) => {
        indices.push(i)
      })

      assert.deepEqual(indices, [0, 1])
    })

    it('should work without purpose parameter', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }]
      const usedElements = []

      await els.eachElement('.selector', async el => {
        usedElements.push(el.getNativeElement().id)
      })

      assert.deepEqual(usedElements, ['el1', 'el2'])
    })

    it('should throw first error if operation fails', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }]

      try {
        await els.eachElement('.selector', async el => {
          throw new Error(`failed on ${el.getNativeElement().id}`)
        })
        throw new Error('should have thrown error')
      } catch (e) {
        expect(e.message).to.equal('failed on el1')
      }
    })
  })

  describe('#expectElement', () => {
    it('should pass when condition is true', async () => {
      helper.elements = [{ id: 'el1' }]

      await els.expectElement('.selector', async () => true)
    })

    it('should accept a function that is not async', async () => {
      helper.elements = [{ id: 'el1' }]

      await els.expectElement('.selector', el => el.getNativeElement().id === 'el1')
    })

    it('should fail when condition is false', async () => {
      helper.elements = [{ id: 'el1' }]

      try {
        await els.expectElement('.selector', async () => false)
        throw new Error('should have thrown error')
      } catch (e) {
        expect(e.cliMessage()).to.include('element (.selector)')
      }
    })
  })

  describe('#expectAnyElement', () => {
    it('should pass when any element matches condition', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }, { id: 'el3' }]

      await els.expectAnyElement('.selector', async el => el.getNativeElement().id === 'el2')
    })

    it('should fail when no element matches condition', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }]

      try {
        await els.expectAnyElement('.selector', async () => false)
        throw new Error('should have thrown error')
      } catch (e) {
        expect(e.cliMessage()).to.include('any element of (.selector)')
      }
    })
  })

  describe('step text', () => {
    let steps
    const onStep = step => steps.push(step.toString())

    beforeEach(() => {
      steps = []
      helper.elements = [{ id: 'el1' }]
      event.dispatcher.on(event.step.started, onStep)
    })

    afterEach(() => event.dispatcher.removeListener(event.step.started, onStep))

    it('should print the function of the step', async () => {
      await els.element('.selector', async el => el.getNativeElement())
      await els.element('.selector', async el => el.getNativeElement(), new StepConfig().retry(2))
      await els.eachElement('.selector', async el => el.getNativeElement())
      await els.expectElement('.selector', async el => !!el)
      expect(steps).to.eql([
        'I first element within ".selector" to "el => el.getNativeElement()"',
        'I first element within ".selector" to "el => el.getNativeElement()"',
        'I for each element within ".selector" to "el => el.getNativeElement()"',
        'I expect element to be within ".selector" to be "el => !!el"',
      ])
    })

    it('should print a locator that is not a string', async () => {
      await els.element({ css: '.selector' }, async () => {})
      await els.element(Locator.build('.selector').as('my element'), async () => {})
      expect(steps[0]).to.include('within "{css: .selector}"')
      expect(steps[1]).to.include('within "my element"')
    })

    it('should print a locator that is not a string when an assertion fails', async () => {
      const failures = []
      for (const check of [els.expectElement, els.expectAnyElement, els.expectAllElements]) {
        await check({ css: '.selector' }, async () => false).catch(err => failures.push(err.cliMessage()))
        recorder.reset()
        recorder.startUnlessRunning()
      }
      expect(failures).to.have.lengthOf(3)
      for (const failure of failures) expect(failure).to.include('({css: .selector})')
    })
  })

  describe('#expectAllElements', () => {
    it('should pass when all elements match condition', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }]

      await els.expectAllElements('.selector', async () => true)
    })

    it('should fail when any element does not match condition', async () => {
      helper.elements = [{ id: 'el1' }, { id: 'el2' }, { id: 'el3' }]

      try {
        await els.expectAllElements('.selector', async el => el.getNativeElement().id !== 'el2')
        throw new Error('should have thrown error')
      } catch (e) {
        expect(e.cliMessage()).to.include('element #2 of (.selector)')
      }
    })
  })

  describe('elements instead of a locator', () => {
    const el = (id, html) => Object.assign(new WebElement({ id }, helper), html ? { html } : {})

    it('uses a WebElement as it is', async () => {
      helper.elements = [{ id: 'located' }]
      const id = await els.element(el('given'), e => e.getNativeElement().id)
      assert.equal(id, 'given')
    })

    it('uses an array of WebElements as it is', async () => {
      const ids = []
      await els.eachElement('purpose', [el('a'), el('b')], e => ids.push(e.getNativeElement().id))
      assert.deepEqual(ids, ['a', 'b'])
    })

    it('searches a locator inside a root WebElement', async () => {
      const root = el('dialog', '<div role="dialog">')
      const searched = []
      root.$$ = async locator => {
        searched.push(locator)
        return [el('cancel'), el('close')]
      }
      await els.expectAnyElement(root, 'button', e => e.getNativeElement().id === 'close')
      assert.deepEqual(searched, ['button'])
      try {
        await els.expectAllElements(root, 'button', e => e.getNativeElement().id === 'close')
        throw new Error('should have thrown error')
      } catch (e) {
        expect(e.cliMessage()).to.include('element #1 of (button inside <div role="dialog">)')
      }
    })

    it('names given elements in assertion messages', async () => {
      try {
        await els.expectElement(el('tab', '<button role="tab">'), () => false)
        throw new Error('should have thrown error')
      } catch (e) {
        expect(e.cliMessage()).to.include('element (<button role="tab">)')
      }
    })
  })
})
