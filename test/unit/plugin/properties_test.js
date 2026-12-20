import fs from 'fs'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import { expect } from 'chai'
import actor from '../../../lib/actor.js'
import container from '../../../lib/container.js'
import event from '../../../lib/event.js'
import recorder from '../../../lib/recorder.js'
import store from '../../../lib/store.js'
import output from '../../../lib/output.js'
import AssertionFailedError from '../../../lib/assert/error.js'
import stepsListener from '../../../lib/listener/steps.js'
import { createTest } from '../../../lib/mocha/test.js'
import plugin from '../../../lib/plugin/properties.js'
import { Property, properties } from '../../../lib/property.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const templateDir = path.join(__dirname, '../../../lib/template/properties')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

class FakeBrowser {
  constructor() {
    this.url = 'http://localhost/'
    this.visible = {}
    this.attributes = {}
    this.texts = {}
    this.calls = []
    this.screenshots = []
    this.sink = null
    this.onStep = null
    this.element = null
  }

  key(locator) {
    return typeof locator === 'string' ? locator : JSON.stringify(locator)
  }

  act(name, arg) {
    this.calls.push(`${name}:${arg}`)
    if (this.element && store.currentStep) store.currentStep.element = this.element
    this.onStep?.(name, arg)
  }

  async amOnPage(url) {
    this.url = `http://localhost${url}`
    this.act('amOnPage', url)
  }

  async click(locator) {
    this.act('click', locator)
  }

  async pressKey(key) {
    this.act('pressKey', key)
  }

  async goBack() {
    this.act('goBack')
  }

  async seeElement(locator) {
    this.calls.push(`seeElement:${this.key(locator)}`)
    if (!this.visible[this.key(locator)]) throw new AssertionFailedError({ customMessage: '' }, `expected element ${this.key(locator)} to be visible`)
  }

  async dontSeeElement(locator) {
    this.calls.push(`dontSeeElement:${this.key(locator)}`)
    if (this.visible[this.key(locator)]) throw new AssertionFailedError({ customMessage: '' }, `expected element ${this.key(locator)} not to be visible`)
  }

  async grabNumberOfVisibleElements(locator) {
    this.calls.push(`grab:${this.key(locator)}`)
    return this.visible[this.key(locator)] || 0
  }

  async grabAttributeFrom(locator, attr) {
    return this.attributes[`${this.key(locator)}@${attr}`]
  }

  async grabAttributeFromAll(locator, attr) {
    return [this.attributes[`${this.key(locator)}@${attr}`]].filter(Boolean)
  }

  async grabTextFrom(locator) {
    return this.texts[this.key(locator)] || ''
  }

  async grabCurrentUrl() {
    return this.url
  }

  async waitForElement(locator, sec = 1) {
    this.calls.push(`waitForElement:${this.key(locator)}`)
    await sleep(sec * 1000)
  }

  async wait(sec) {
    await sleep(sec * 1000)
  }

  async saveScreenshot(name) {
    this.screenshots.push(name)
  }

  _propertyListen(sink) {
    this.sink = sink
  }

  _propertyUnlisten() {
    this.sink = null
  }
}

let browser
let I
let outputDir

function clearProperties() {
  properties.list.clear()
  properties.declared.clear()
  properties.violations = []
  properties.errors = []
  properties.coverage = {}
  properties.reset()
}

async function setup(config = {}) {
  event.cleanDispatcher()
  event.dispatcher.removeAllListeners(event.property.violation)
  event.dispatcher.removeAllListeners(event.property.error)
  stepsListener()
  event.dispatcher.emit(event.hook.passed, {})
  recorder.start()
  await plugin({ specs: [], screenshots: false, ...config })
}

async function runTest(scenario) {
  const test = createTest('property test')
  event.emit(event.test.started, test)
  try {
    await scenario()
    await recorder.promise()
  } catch (err) {
    test.err = err
    recorder.session.start('teardown')
  }
  event.emit(event.test.after, test)
  await recorder.promise()
  return test
}

describe('properties', function () {
  this.timeout(10000)

  before(() => {
    global.Property = Property
    outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'properties-'))
  })

  after(() => {
    delete global.Property
    store.outputDir = null
    store.saveStepTargetElement = false
    fs.rmSync(outputDir, { recursive: true, force: true })
  })

  beforeEach(async () => {
    browser = Object.assign(browser || new FakeBrowser(), new FakeBrowser())
    await container.clear({ Playwright: browser })
    store.actor = null
    store.outputDir = outputDir
    I = actor({}, container)
    await container.started()
    clearProperties()
  })

  afterEach(() => {
    output.level(0)
    recorder.reset()
  })

  describe('Property chain', () => {
    it('registers a property with its options on check()', () => {
      const check = () => {}
      Property('chain')
        .when(() => true)
        .url('/a/*')
        .timeout(500)
        .async()
        .retry(2)
        .warning()
        .check(check)
      const property = properties.list.get('chain')
      expect(property.options).to.include({ timeout: 500, async: true, retry: 2, severity: 'warning', check })
      expect(property.options.url).to.eql(['/a/*'])
    })

    it('does not register skipped properties', () => {
      Property.skip('skipped').check(() => {})
      expect(properties.list.has('skipped')).to.be.false
    })

    it('rejects duplicate names', () => {
      Property('twice').check(() => {})
      expect(() => Property('twice').check(() => {})).to.throw('declared twice')
    })

    it('rejects a property without check', async () => {
      Property('unfinished').when(() => true)
      let error
      await properties.load([]).catch(err => (error = err))
      expect(error.message).to.include('has no .check()')
    })

    it('matches steps by when() and url()', () => {
      const property = Property('matching')
        .url('/projects/*')
        .when(step => step.name === 'click')
        .check(() => {})
      expect(property.matches({ name: 'click', path: '/projects/1' })).to.be.true
      expect(property.matches({ name: 'click', path: '/users/1' })).to.be.false
      expect(property.matches({ name: 'fillField', path: '/projects/1' })).to.be.false
      expect(property.matches({ name: 'click', path: null })).to.be.true
    })

    it('loads properties from files', async () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'property-specs-'))
      fs.writeFileSync(path.join(dir, 'a.js'), "Property('from file').check(() => {})\n")
      await properties.load('*.js', dir)
      expect(properties.list.get('from file').file).to.equal('a.js')
      fs.rmSync(dir, { recursive: true, force: true })
    })
  })

  describe('plugin', () => {
    it('reports a violation without failing the test', async () => {
      Property('no dialog').check(({ I }) => I.dontSeeElement({ role: 'dialog' }))
      await setup()
      const events = []
      properties.onViolation(record => events.push(record))
      browser.visible['{"role":"dialog"}'] = 1

      const test = await runTest(() => I.click('Open'))

      expect(test.err).to.be.undefined
      expect(events).to.have.length(1)
      expect(events[0]).to.include({ property: 'no dialog', severity: 'error', source: 'test', test: 'property test' })
      expect(events[0].message).to.include('not to be visible')
      expect(events[0].step).to.eql({ index: 1, code: 'I.click("Open")', url: '/' })
      expect(test.notes).to.deep.include({ type: 'property', text: `no dialog: ${events[0].message}` })
      expect(test.steps.map(step => step.name)).to.eql(['click', 'dontSeeElement'])
      expect(test.steps[1].metaStep.toString()).to.equal('Property: no dialog')
    })

    it('keeps passing checks out of test.steps', async () => {
      Property('passing').check(({ I }) => I.dontSeeElement({ role: 'dialog' }))
      await setup()
      const test = await runTest(() => {
        I.click('a')
        I.click('b')
      })
      expect(test.steps.map(step => step.name)).to.eql(['click', 'click'])
      expect(properties.coverage.passing).to.eql({ exercised: 2, passed: 2, violated: 0, errors: 0 })
    })

    it('runs checks only after acting steps and not for its own commands', async () => {
      let runs = 0
      Property('counter').check(({ I }) => {
        runs++
        I.grabNumberOfVisibleElements('a')
      })
      await setup()
      browser.visible['#x'] = 1
      await runTest(() => {
        I.seeElement('#x')
        I.grabNumberOfVisibleElements('#x')
        I.click('a')
      })
      expect(runs).to.equal(1)
    })

    it('runs before() before the step and check() after it', async () => {
      browser.element = { text: 'Save', attrs: {} }
      let seen
      Property('ordered')
        .before(async ({ I }) => ({ count: await I.grabNumberOfVisibleElements('before') }))
        .check(async ({ I, step, before }) => {
          seen = { before, element: step.element }
          await I.grabNumberOfVisibleElements('after')
        })
      await setup()
      await runTest(() => I.click('Save'))
      expect(browser.calls).to.eql(['grab:before', 'click:Save', 'grab:after'])
      expect(seen.before).to.eql({ count: 0 })
      expect(seen.element.text).to.equal('Save')
    })

    it('allows only read-only commands and reports other calls as property errors', async () => {
      Property('acting').check(({ I }) => I.click('nope'))
      await setup()
      const errors = []
      event.dispatcher.on(event.property.error, record => errors.push(record))
      const test = await runTest(() => {
        for (let i = 0; i < 5; i++) I.click('a')
      })
      expect(test.err).to.be.undefined
      expect(errors).to.have.length(3)
      expect(errors[0].message).to.include("I.click() can't be used in a property")
      expect(browser.calls.filter(call => call === 'click:nope')).to.be.empty
    })

    it('treats wait(seconds) as not allowed', async () => {
      Property('waiting').check(({ I }) => I.wait(1))
      await setup()
      await runTest(() => I.click('a'))
      expect(properties.errors[0].message).to.include('I.wait()')
    })

    it('stops checks that exceed the shared check window', async () => {
      Property('slow').check(({ I }) => I.waitForElement('#late', 0.5))
      Property('after slow').check(({ I }) => I.waitForElement('#late', 0.5))
      await setup({ checkTimeout: 100 })
      const started = Date.now()
      await runTest(() => I.click('a'))
      expect(Date.now() - started).to.be.below(450)
      expect(properties.violations.map(v => v.message)).to.eql(['property check timed out after 100ms', 'property check timed out after 100ms'])
    })

    it('runs a property with timeout() with its own limit', async () => {
      Property('own limit')
        .timeout(800)
        .check(({ I }) => I.waitForElement('#late', 0.2))
      await setup({ checkTimeout: 50 })
      await runTest(() => I.click('a'))
      expect(properties.violations).to.be.empty
      expect(properties.coverage['own limit'].passed).to.equal(1)
    })

    it('runs async checks in the background and awaits them at the end of the test', async () => {
      const order = []
      Property('background')
        .async()
        .timeout(500)
        .check(async ({ step }) => {
          await sleep(150)
          order.push(`check:${step.args[0]}`)
        })
      Property('no I in async')
        .async()
        .check(({ I }) => I.seeElement('a'))
      await setup()
      browser.onStep = (name, arg) => order.push(`${name}:${arg}`)
      await runTest(() => {
        I.click('a')
        I.click('b')
      })
      expect(order).to.eql(['click:a', 'click:b', 'check:a', 'check:b'])
      expect(properties.errors.map(e => e.property)).to.eql(['no I in async', 'no I in async'])
    })

    it('retries a failing check and disables auto retries inside', async () => {
      let attempts = 0
      const autoRetries = []
      Property('flaky')
        .retry(2)
        .check(() => {
          autoRetries.push(store.autoRetries)
          if (++attempts < 2) throw new AssertionFailedError({ customMessage: '' }, 'not yet')
        })
      await setup()
      store.autoRetries = true
      await runTest(() => I.click('a'))
      store.autoRetries = false
      expect(attempts).to.equal(2)
      expect(autoRetries).to.eql([false, false])
      expect(properties.violations).to.be.empty
    })

    it('keeps the history of earlier steps', async () => {
      const seen = []
      Property('history').check(({ step, history }) => {
        seen.push({ current: step.args[0], earlier: history.steps.map(s => s.args[0]), last: history.last()[0]?.args[0], previousUrl: step.previousUrl })
      })
      await setup()
      await runTest(() => {
        I.amOnPage('/a')
        I.click('b')
      })
      expect(seen).to.eql([
        { current: '/a', earlier: [], last: undefined, previousUrl: null },
        { current: 'b', earlier: ['/a'], last: '/a', previousUrl: 'http://localhost/a' },
      ])
      expect(properties.history.find(s => s.name === 'click').args).to.eql(['b'])
    })

    it('collects network, errors and dialogs of the step', async () => {
      let record
      Property('record').check(({ step }) => (record = step))
      await setup()
      browser.onStep = () => {
        browser.sink('requests', { method: 'POST', url: 'http://localhost/api', path: '/api', resourceType: 'fetch' })
        browser.sink('responses', { method: 'POST', url: 'http://localhost/api', path: '/api', status: 201, ok: true, resourceType: 'fetch' })
        browser.sink('pageErrors', { message: 'boom' })
        browser.sink('consoleErrors', 'bad')
        browser.sink('dialogs', { type: 'alert', message: 'hi' })
        browser.sink('popups', { url: 'http://localhost/new' })
      }
      await runTest(() => I.click('Save'))
      expect(record.requests).to.have.length(1)
      expect(record.responses[0].status).to.equal(201)
      expect(record.pageErrors).to.eql([{ message: 'boom' }])
      expect(record.consoleErrors).to.eql(['bad'])
      expect(record.dialogs).to.eql([{ type: 'alert', message: 'hi' }])
      expect(record.popups).to.eql([{ url: 'http://localhost/new' }])
      expect(record.url).to.equal('http://localhost/')
      expect(record.source).to.equal('test')
    })

    it('waits for a response with waitForResponse()', async () => {
      Property('save request')
        .async()
        .timeout(500)
        .check(async ({ step }) => {
          const response = await step.waitForResponse({ method: ['POST', 'PUT'], path: '/api/*' }, 300)
          if (!response.ok) throw new AssertionFailedError({ customMessage: '' }, `${response.path} returned ${response.status}`)
        })
      await setup()
      browser.onStep = (name, arg) => {
        if (arg === 'late') setTimeout(() => browser.sink('responses', { method: 'POST', path: '/api/items', status: 500, ok: false }), 100)
      }
      await runTest(() => I.click('late'))
      await runTest(() => I.click('none'))
      expect(properties.violations.map(v => v.message)).to.eql(['/api/items returned 500', 'no response matching {"method":["POST","PUT"],"path":"/api/*"} within 300ms'])
    })

    it('fails the test after the violating step with failOn=test', async () => {
      Property('strict').check(({ I }) => I.dontSeeElement('#error'))
      Property('lenient')
        .warning()
        .check(({ I }) => I.dontSeeElement('#warning'))
      await setup({ failOn: 'test' })
      browser.visible['#warning'] = 1
      browser.onStep = (name, arg) => {
        if (arg === 'b') browser.visible['#error'] = 1
      }
      const test = await runTest(() => {
        I.click('a')
        I.click('b')
        I.click('c')
      })
      expect(test.err.message).to.include('Property "strict" violated')
      expect(browser.calls.filter(call => call.startsWith('click'))).to.eql(['click:a', 'click:b'])
      expect(properties.violations.map(v => v.severity)).to.eql(['warning', 'error', 'warning'])
    })

    it('sets the exit code with failOn=run', async () => {
      Property('run level').check(() => {
        throw new AssertionFailedError({ customMessage: '' }, 'broken')
      })
      await setup({ failOn: 'run' })
      const exitCode = process.exitCode
      await runTest(() => I.click('a'))
      event.emit(event.all.result, {})
      expect(process.exitCode).to.equal(1)
      process.exitCode = exitCode
    })

    it('fails on properties.noErrors()', async () => {
      Property('noErrors').check(({ I }) => I.seeElement('#missing'))
      await setup()
      let error
      await runTest(async () => {
        I.click('a')
        await recorder.promise()
        try {
          properties.noErrors()
        } catch (err) {
          error = err
        }
      })
      expect(error.inspect()).to.include('noErrors: expected element #missing to be visible')
    })

    it('saves a screenshot on violation', async () => {
      Property('screenshot').check(({ I }) => I.seeElement('#missing'))
      await setup({ screenshots: true })
      await runTest(() => I.click('a'))
      expect(browser.screenshots).to.eql(['property.property_test.1.png'])
      expect(properties.violations[0].screenshot).to.include('property.property_test.1.png')
    })

    it('summarizes results into a deduplicated report with coverage', async () => {
      Property('broken').check(({ I }) => I.seeElement('#missing'))
      Property('never')
        .when(() => false)
        .check(() => {})
      await setup()
      await runTest(() => {
        I.click('a')
        I.click('b')
      })
      properties.merge({ violations: [{ ...properties.violations[0], test: 'other test' }], coverage: { broken: { exercised: 1, violated: 1 } } })
      event.emit(event.all.result, {})
      const report = JSON.parse(fs.readFileSync(path.join(outputDir, 'properties.json'), 'utf8'))
      expect(report.violations).to.have.length(1)
      expect(report.violations[0]).to.include({ property: 'broken', count: 3 })
      expect(report.violations[0].tests).to.eql(['property test', 'other test'])
      expect(report.coverage).to.eql({
        broken: { exercised: 3, passed: 0, violated: 3, errors: 0 },
        never: { exercised: 0, passed: 0, violated: 0, errors: 0 },
      })
    })

    it('respects skip and only', async () => {
      Property('one').check(() => {})
      Property('two').check(() => {})
      Property('three').check(() => {})
      await setup({ skip: ['one'], only: ['one', 'two'] })
      expect([...properties.list.keys()]).to.eql(['two'])
    })

    it('prints passing checks only in debug mode', async () => {
      Property('quiet').check(({ I }) => I.grabNumberOfVisibleElements('#x'))
      await setup()
      const printed = []
      const print = output.print
      output.print = (...args) => printed.push(args.join(' '))
      output.level(1)
      try {
        await runTest(() => I.click('a'))
      } finally {
        output.print = print
      }
      expect(printed.join('\n')).not.to.include('quiet')
    })
  })

  describe('default properties', () => {
    const templates = new Map()

    before(async () => {
      clearProperties()
      for (const file of fs.readdirSync(templateDir)) await import(path.join(templateDir, file))
      for (const [name, property] of properties.list) templates.set(name, property)
    })

    async function check(name, prepare, scenario) {
      properties.list = new Map([[name, templates.get(name)]])
      properties.coverage = {}
      await setup()
      prepare()
      await runTest(scenario)
      return properties.violations.filter(v => v.property === name).map(v => v.message)
    }

    const cases = {
      'no uncaught page errors': [() => {}, () => (browser.onStep = () => browser.sink('pageErrors', { message: 'boom' }))],
      'no console errors': [() => {}, () => (browser.onStep = () => browser.sink('consoleErrors', 'bad'))],
      'page loads do not fail with 5xx': [
        () => (browser.onStep = () => browser.sink('responses', { method: 'GET', path: '/', status: 200, resourceType: 'document' })),
        () => (browser.onStep = () => browser.sink('responses', { method: 'GET', path: '/', status: 502, resourceType: 'document' })),
      ],
      'API calls do not fail with 5xx': [
        () => (browser.onStep = () => browser.sink('responses', { method: 'POST', path: '/api', status: 200, resourceType: 'fetch' })),
        () => (browser.onStep = () => browser.sink('responses', { method: 'POST', path: '/api', status: 500, resourceType: 'xhr' })),
      ],
      'at most one modal dialog is open': [() => (browser.visible['{"role":"dialog"}'] = 1), () => (browser.visible['{"role":"dialog"}'] = 2)],
      'Escape closes an open dialog': [
        () => {
          browser.visible['{"role":"dialog"}'] = 1
          browser.onStep = () => (browser.visible['{"role":"dialog"}'] = 0)
        },
        () => (browser.visible['{"role":"dialog"}'] = 1),
      ],
      'Escape closes an open menu': [
        () => {
          browser.visible['{"role":"menu"}'] = 1
          browser.onStep = () => (browser.visible['{"role":"menu"}'] = 0)
        },
        () => (browser.visible['{"role":"listbox"}'] = 1),
      ],
      'exactly one tab is selected per tab list': [() => {}, () => (browser.visible['{"xpath":"//*[@role=\\"tablist\\"][count(.//*[@role=\\"tab\\"][@aria-selected=\\"true\\"]) != 1]"}'] = 1)],
      'clicking a tab selects it': [
        () => {
          browser.element = { text: 'Code', attrs: { role: 'tab' } }
          browser.attributes['{"role":"tab","name":"Code"}@aria-selected'] = 'true'
        },
        () => {
          browser.element = { text: 'Code', attrs: { role: 'tab' } }
          browser.attributes['{"role":"tab","name":"Code"}@aria-selected'] = 'false'
        },
      ],
      'invalid fields explain why': [
        () => {
          browser.visible['[aria-invalid="true"]'] = 1
          browser.attributes['[aria-invalid="true"]@aria-describedby'] = 'email-error'
          browser.texts['[id="email-error"]'] = 'Email is required'
        },
        () => {
          browser.visible['[aria-invalid="true"]'] = 1
          browser.visible['[aria-invalid="true"]:not([aria-describedby]):not([aria-errormessage])'] = 1
        },
      ],
      'a rejected submit explains what is wrong': [
        () => {
          browser.visible['{"role":"alert"}'] = 1
          browser.onStep = () => browser.sink('responses', { method: 'POST', path: '/form', status: 422 })
        },
        () => (browser.onStep = () => browser.sink('responses', { method: 'POST', path: '/form', status: 422 })),
      ],
      'loading does not get stuck': [() => (browser.onStep = (name, arg) => (browser.visible['{"role":"progressbar"}'] = ['a', '/b'].includes(arg) ? 1 : 0)), () => (browser.visible['{"role":"progressbar"}'] = 1)],
      'a deleted resource stays deleted': [
        () => (browser.onStep = (name, arg) => browser.sink('responses', { method: arg === 'a' ? 'DELETE' : 'GET', url: `http://localhost/items/${arg === 'a' ? 1 : 2}`, ok: true })),
        () => (browser.onStep = (name, arg) => browser.sink('responses', { method: arg === 'a' ? 'DELETE' : 'GET', url: 'http://localhost/items/1', path: '/items/1', ok: true })),
      ],
      'Back returns to the previous URL': [
        () => (browser.onStep = name => name === 'goBack' && (browser.url = 'http://localhost/a')),
        () => (browser.onStep = name => name === 'goBack' && (browser.url = 'http://localhost/c')),
      ],
    }

    const scenario = () => {
      I.amOnPage('/a')
      I.click('a')
      I.amOnPage('/b')
      I.click('b')
      I.pressKey('Escape')
      I.click('c')
      I.goBack()
    }

    it('has a test case for every template', () => {
      expect(Object.keys(cases).sort()).to.eql([...templates.keys()].sort())
    })

    for (const [name, [passing, violating]] of Object.entries(cases)) {
      it(`${name}: passes`, async () => {
        expect(await check(name, passing, scenario)).to.eql([])
      })

      it(`${name}: reports a violation`, async () => {
        expect(await check(name, violating, scenario)).to.have.length.above(0)
      })
    }
  })
})
