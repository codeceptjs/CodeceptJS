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
import WebElement from '../../../lib/element/WebElement.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const templateDir = path.join(__dirname, '../../../lib/template/properties')
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

function node({ text = '', attrs = {}, children = {}, explained = false } = {}) {
  return {
    textContent: async () => text,
    getAttribute: async name => attrs[name] ?? null,
    evaluate: async () => explained,
    $$: async locator => children[locator] || [],
  }
}

class Playwright {
  constructor() {
    this.url = 'http://localhost/'
    this.visible = {}
    this.attributes = {}
    this.texts = {}
    this.calls = []
    this.screenshots = []
    this.logs = []
    this.onStep = null
    this.element = null
    this.found = {}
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

  async _locate(locator) {
    return this.found[this.key(locator)] || []
  }

  async grabWebElements(locator) {
    return (await this._locate(locator)).map(el => new WebElement(el, this))
  }

  async grabCurrentUrl() {
    return this.url
  }

  async grabBrowserLogs() {
    return this.logs.splice(0)
  }

  async waitForElement(locator, sec = 1) {
    this.calls.push(`waitForElement:${this.key(locator)}`)
    await sleep(sec * 1000)
  }

  async wait(sec) {
    await sleep(sec * 1000)
  }

  async decideVisually(statement) {
    this.calls.push(`decideVisually:${statement}`)
  }

  async saveScreenshot(name) {
    this.screenshots.push(name)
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
    browser = Object.assign(browser || new Playwright(), new Playwright())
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
        .timeout(500)
        .async()
        .retry(2)
        .warning()
        .check(check)
      const property = properties.list.get('chain')
      expect(property.options).to.include({ timeout: 500, async: true, retry: 2, severity: 'warning', check })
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
      expect(events[0]).to.include({ property: 'no dialog', severity: 'error', test: 'property test' })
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
        .before(async ({ I, helper }) => ({ count: await I.grabNumberOfVisibleElements('before'), helper }))
        .check(async ({ I, helper, step, before }) => {
          seen = { before, helper, step }
          await I.grabNumberOfVisibleElements('after')
        })
      await setup()
      const test = await runTest(() => I.click('Save'))
      expect(browser.calls).to.eql(['grab:before', 'click:Save', 'grab:after'])
      expect(seen.before).to.eql({ count: 0, helper: browser })
      expect(seen.helper).to.equal(browser)
      expect(seen.step).to.equal(test.steps[0])
      expect(seen.step.toCode()).to.equal('I.click("Save")')
      expect(seen.step.element.text).to.equal('Save')
    })

    it('runs when() after the step with the step, its element and the url', async () => {
      browser.element = { text: 'Save', attrs: {} }
      const seen = []
      Property('where')
        .when(async ({ step, url, I, helper }) => {
          seen.push({ name: step.name, element: step.element?.text, url, dialogs: await I.grabNumberOfVisibleElements('dialog'), helper })
          return url.startsWith('/projects') && step.element
        })
        .check(({ when }) => seen.push(when.text))
      await setup()
      await runTest(() => {
        I.amOnPage('/users')
        I.amOnPage('/projects/1')
      })
      expect(seen).to.eql([
        { name: 'amOnPage', element: 'Save', url: '/users', dialogs: 0, helper: browser },
        { name: 'amOnPage', element: 'Save', url: '/projects/1', dialogs: 0, helper: browser },
        'Save',
      ])
      expect(browser.calls.slice(0, 2)).to.eql(['amOnPage:/users', 'grab:dialog'])
      expect(properties.coverage.where.exercised).to.equal(1)
    })

    it('does not run check() when when() returns an empty array', async () => {
      let runs = 0
      Property('nothing found')
        .when(({ I }) => I.grabWebElements({ role: 'dialog' }))
        .check(() => runs++)
      await setup()
      await runTest(() => I.click('a'))
      expect(runs).to.equal(0)
      expect(properties.coverage['nothing found']).to.eql({ exercised: 0, passed: 0, violated: 0, errors: 0 })
    })

    it('runs check() only on steps where when() finds elements and not after they are gone', async () => {
      let open = false
      browser.onStep = (name, arg) => {
        if (name === 'click') open = arg === 'Open'
        browser.found['#dialog'] = open ? [node({ text: 'Dialog' })] : []
      }
      const ran = []
      Property('open dialog')
        .when(({ I }) => I.grabWebElements('#dialog'))
        .check(({ step }) => {
          ran.push(step.args[0])
          if (!open) throw new AssertionFailedError({ customMessage: '' }, 'dialog is gone')
        })
      await setup()
      await runTest(() => {
        I.amOnPage('/page')
        I.click('Open')
        I.click('Close')
      })
      expect(ran).to.eql(['Open'])
      expect(properties.coverage['open dialog']).to.eql({ exercised: 1, passed: 1, violated: 0, errors: 0 })
      expect(properties.violations).to.eql([])
      expect(properties.errors).to.eql([])
    })

    it('runs check() once per item of an array and names the item in violations', async () => {
      browser.found['{"role":"dialog"}'] = [node({ text: 'One' }), node({ text: 'Two' })]
      const seen = []
      Property('per dialog')
        .when(({ I }) => I.grabWebElements({ role: 'dialog' }))
        .check(async ({ when: dialog }) => {
          const text = await dialog.getText()
          seen.push(text)
          if (text === 'Two') throw new AssertionFailedError({ customMessage: '' }, 'no close button')
        })
      await setup()
      await runTest(() => I.click('a'))
      expect(seen).to.eql(['One', 'Two'])
      expect(properties.coverage['per dialog']).to.include({ exercised: 2, passed: 1, violated: 1 })
      expect(properties.violations.map(v => v.message)).to.eql(['#2: no close button'])
    })

    it('reports an error thrown in when() as a property error', async () => {
      let runs = 0
      Property('broken when')
        .when(() => {
          throw new Error('bad filter')
        })
        .check(() => runs++)
      await setup()
      await runTest(() => I.click('a'))
      expect(runs).to.equal(0)
      expect(properties.violations).to.be.empty
      expect(properties.errors.map(e => e.message)).to.eql(['bad filter'])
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

    it('allows decide commands and does not run checks after them', async () => {
      Property('labels').check(({ I }) => I.decideVisually('labels are visible'))
      await setup()
      await runTest(() => {
        I.click('a')
        I.decideVisually('page is shown')
      })
      expect(browser.calls).to.eql(['click:a', 'decideVisually:labels are visible', 'decideVisually:page is shown'])
      expect(properties.errors).to.eql([])
      expect(properties.coverage.labels.passed).to.equal(1)
    })

    it('runs checks only after amOnPage, click and fillField by default', async () => {
      const ran = []
      Property('steps').check(({ step }) => ran.push(step.name))
      await setup()
      await runTest(() => {
        I.amOnPage('/a')
        I.click('a')
        I.pressKey('Escape')
        I.dontSeeElement('#x')
      })
      expect(ran).to.eql(['amOnPage', 'click'])
    })

    it('runs checks after the steps set in the steps option', async () => {
      const ran = []
      Property('steps').check(({ step }) => ran.push(step.name))
      await setup({ steps: 'click,pressKey' })
      await runTest(() => {
        I.amOnPage('/a')
        I.click('a')
        I.pressKey('Escape')
      })
      expect(ran).to.eql(['click', 'pressKey'])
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
        seen.push({ current: step.args[0], earlier: history.steps.map(s => s.args[0]), last: history.last()[0]?.args[0] })
      })
      await setup()
      await runTest(() => {
        I.amOnPage('/a')
        I.click('b')
      })
      expect(seen).to.eql([
        { current: '/a', earlier: [], last: undefined },
        { current: 'b', earlier: ['/a'], last: '/a' },
      ])
      expect(properties.history.find(s => s.name === 'click').args).to.eql(['b'])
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

    it('fails the test once when a retry rule is active, as with retryFailedStep', async () => {
      Property('strict').check(({ I }) => I.dontSeeElement('#error'))
      await setup({ failOn: 'test' })
      browser.onStep = (name, arg) => {
        if (arg === 'a') browser.visible['#error'] = 1
      }
      const test = await runTest(() => {
        recorder.retry({ retries: 2 })
        I.click('a')
        I.click('b')
      })
      expect(test.err.message).to.include('Property "strict" violated')
      expect(properties.violations).to.have.length(1)
      expect(browser.calls.filter(call => call.startsWith('click'))).to.eql(['click:a'])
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
      await setup({ steps: ['amOnPage', 'click', 'fillField', 'pressKey'] })
      prepare()
      await runTest(scenario)
      return properties.violations.filter(v => v.property === name).map(v => v.message)
    }

    const cases = {
      'no console errors': [() => (browser.onStep = () => browser.logs.push({ type: () => 'log', text: () => 'fine' })), () => (browser.onStep = () => browser.logs.push({ type: () => 'error', text: () => 'bad' }))],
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
        () => (browser.element = Object.assign(new WebElement(node({ attrs: { 'aria-selected': 'true' } }), browser), { attrs: { role: 'tab' } })),
        () => (browser.element = Object.assign(new WebElement(node({ attrs: { 'aria-selected': 'false' } }), browser), { attrs: { role: 'tab' } })),
      ],
      'every dialog offers Close or Cancel': [
        () => (browser.found['{"role":"dialog"}'] = [node({ children: { button: [node({ text: 'Save' }), node({ attrs: { 'aria-label': 'Close' } })] } })]),
        () => (browser.found['{"role":"dialog"}'] = [node({ children: { button: [node({ text: 'Save' })] } })]),
      ],
      'invalid fields explain why': [
        () => {
          browser.visible['[aria-invalid="true"]'] = 1
          browser.found['[aria-invalid="true"]'] = [node({ explained: true })]
        },
        () => {
          browser.visible['[aria-invalid="true"]'] = 1
          browser.found['[aria-invalid="true"]'] = [node({ explained: true }), node({ explained: false })]
        },
      ],
      'loading does not get stuck': [() => (browser.onStep = (name, arg) => (browser.visible['{"role":"progressbar"}'] = ['a', '/b'].includes(arg) ? 1 : 0)), () => (browser.visible['{"role":"progressbar"}'] = 1)],
    }

    const scenario = () => {
      I.amOnPage('/a')
      I.click('a')
      I.amOnPage('/b')
      I.click('b')
      I.pressKey('Escape')
      I.click('c')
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
