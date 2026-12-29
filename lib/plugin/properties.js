import fs from 'fs'
import path from 'path'
import { isMainThread, threadId } from 'worker_threads'
import container from '../container.js'
import event from '../event.js'
import output from '../output.js'
import recorder from '../recorder.js'
import store from '../store.js'
import MetaStep from '../step/meta.js'
import AssertionFailedError from '../assert/error.js'
import { TimeoutError } from '../timeout.js'
import { clearString } from '../utils.js'
import { properties } from '../property.js'
import { parsePluginArgs, getBrowserHelper } from '../utils/pluginParser.js'

const defaultConfig = {
  specs: './properties/*.js',
  steps: ['amOnPage', 'click', 'fillField'],
  skip: [],
  only: [],
  failOn: 'none',
  checkTimeout: 1000,
  history: 50,
  screenshots: true,
  outputFile: 'properties.json',
}

const FAIL_ON = ['none', 'test', 'run']
const READ_ONLY = /^(see|dontSee|grab|wait.|expect|decide)/
const PART_PREFIX = 'properties.part.'

/**
 * Checks properties — rules about the application written once in `./properties/*.js` — after the steps that change the page (`amOnPage`, `click`, `fillField` by default).
 * A property observes the page with ordinary CodeceptJS commands (`I.see*`, `I.dontSee*`, `I.grab*`, `I.wait*`, `I.expect*`, `I.decide*`)
 * or with any assertion library, and reports violations without failing the test.
 * Network and logs are read through `I` as well (`I.waitForResponse`, `I.seeTraffic`, `I.grabRecordedNetworkTraffics`, `I.grabBrowserLogs`);
 * for anything `I` can't do, `.when()`, `.before()` and `.check()` receive the browser `helper`.
 *
 * `.when()` runs after the step and decides where the property applies: it filters on the `step` and the page `url`
 * and returns the elements to check. A falsy value or an empty array skips the check, an array runs it once per item.
 * `.check()` gets the value as `when` and asserts with `I` or with the element functions of `codeceptjs/els`.
 *
 * ```js
 * // properties/dialogs.js
 * import { expectAnyElement } from 'codeceptjs/els'
 *
 * Property('every dialog offers Close or Cancel')
 *   .when(({ I }) => I.grabWebElements({ role: 'dialog' }))
 *   .check(({ when: dialog }) => expectAnyElement(dialog, 'button', async button => /close|cancel/i.test(await button.getText())))
 * ```
 *
 * Create `./properties` with the default properties:
 *
 * ```
 * npx codeceptjs generate:properties
 * ```
 *
 * #### Configuration
 *
 * ```js
 * plugins: {
 *   properties: {
 *     enabled: true,
 *     specs: './properties/*.js',
 *     steps: ['amOnPage', 'click', 'fillField'],
 *     failOn: 'none',
 *   }
 * }
 * ```
 *
 * * `specs` — glob(s) of property files. Default: `./properties/*.js`
 * * `steps` — names of steps after which properties are checked. Default: `['amOnPage', 'click', 'fillField']`
 * * `skip` — names of properties to disable
 * * `only` — run only properties with these names
 * * `failOn` — `'none'` (default): report only; `'test'`: a violation fails the test right after the step;
 *   `'run'`: the process exits with code 1 when a property was violated. Warnings (`.warning()`) never fail
 * * `checkTimeout` — ms all checks of one step may take together. Default: 1000
 * * `history` — number of earlier steps kept in `history`. Default: 50
 * * `screenshots` — save a screenshot of the page on a violation into `output/properties`. Default: true
 * * `outputFile` — report file in the output directory. Default: `properties.json`
 *
 * Violations are printed under the step that caused them, added to the test as notes (`type: 'property'`),
 * emitted as `property.violation` events, summarized after the run and written to `output/properties.json`.
 * Passing checks are printed only with `--debug`.
 *
 * Read more in [Property-Based Testing](https://codecept.io/property-based-testing/).
 *
 * CLI examples:
 *
 * ```
 * npx codeceptjs run -p properties
 * npx codeceptjs run -p properties:failOn=test
 * npx codeceptjs run -p properties:specs=./checks/*.js
 * npx codeceptjs run -p properties:steps=amOnPage,click,fillField,pressKey
 * ```
 */
export default async function (config = {}) {
  const options = { ...defaultConfig, ...config, ...parsePluginArgs(config._args) }
  options.checkTimeout = Number(options.checkTimeout)
  options.steps = [options.steps].flat().flatMap(steps => String(steps).split(','))
  if (!FAIL_ON.includes(options.failOn)) {
    output.error(`properties: unknown failOn="${options.failOn}". Valid: ${FAIL_ON.join(', ')}`)
    return
  }

  properties.historyLimit = Number(options.history)
  properties.reset()
  await properties.load(options.specs)
  properties.select(options)
  store.saveStepTargetElement = true

  new PropertyRunner(options).listen()
}

class PropertyStep extends MetaStep {
  constructor(name) {
    super('Property', name)
  }

  toString() {
    return `Property: ${this.title}`
  }
}

class PropertyRunner {
  constructor(options) {
    this.options = options
    this.helper = null
    this.test = null
    this.running = false
    this.records = new Map()
    this.pending = new Set()
    this.stepErrors = new WeakSet()
    this.failure = null
    this.index = 0
  }

  listen() {
    const on = (name, fn) => event.dispatcher.on(name, fn)
    on(event.test.started, test => this.start(test))
    on(event.step.before, step => this.isActing(step) && this.scheduleBefore(step))
    on(event.step.after, step => this.isActing(step) && recorder.add('properties: check', () => this.afterStep(step), false, false))
    on(event.step.failed, (step, err) => this.stepFailed(step, err))
    event.dispatcher.prependListener(event.test.after, () => this.finish())
    on(event.all.result, () => this.allResult())
    on(event.workers.before, () => this.partFiles().forEach(file => fs.unlinkSync(file)))
    on(event.workers.result, () => this.workersResult())
  }

  stepFailed(step, err) {
    if (this.running) return err instanceof Object && this.stepErrors.add(err)
    this.records.delete(step)
  }

  isActing(step) {
    return !!this.test && !this.running && !store.dryRun && properties.list.size > 0 && typeof step.helper === 'object' && !!step.helper && this.options.steps.includes(step.name)
  }

  start(test) {
    this.test = test
    this.index = 0
    this.failure = null
    this.records.clear()
    properties.reset()
    this.helper ||= getBrowserHelper()
    this.I ||= this.actor(true)
    this.noI ||= this.actor(false)
  }

  finish() {
    if (!this.test) return
    recorder.add('properties: finish', async () => {
      await Promise.allSettled([...this.pending])
      this.test = null
      this.records.clear()
    })
  }

  record(step) {
    if (!this.records.has(step)) this.records.set(step, { step, index: ++this.index, path: null, before: {} })
    return this.records.get(step)
  }

  active() {
    return [...properties.list.values()].filter(property => (properties.errorCounts[property.name] || 0) < 3)
  }

  actor(readOnly) {
    const I = container.support('I')
    return new Proxy(I, {
      get: (target, name) => {
        const value = target[name]
        if (typeof value !== 'function' || (readOnly && READ_ONLY.test(String(name)))) return value
        return () => {
          throw new Error(`I.${String(name)}() can't be used in ${readOnly ? 'a property' : 'an async property'}`)
        }
      },
    })
  }

  scheduleBefore(step) {
    const withBefore = this.active().filter(property => property.options.before)
    if (!withBefore.length) return
    recorder.add('properties: before', async () => {
      const record = this.record(step)
      this.running = true
      try {
        for (const property of withBefore) {
          const limit = this.limit(property)
          const { value, error } = await this.attempt(property, () => property.options.before({ I: this.I, helper: this.helper, step }), limit, limit)
          if (error) await this.report(property, record, error, false)
          else record.before[property.name] = value
        }
      } finally {
        this.running = false
      }
    })
  }

  async afterStep(step) {
    const record = this.record(step)
    this.records.delete(step)
    record.path = pathOf(await this.currentUrl())
    this.throwFailure()

    const deadline = Date.now() + this.options.checkTimeout
    const runs = []
    this.running = true
    try {
      for (const property of this.active()) runs.push(...(await this.when(property, record, property.options.timeout ? Date.now() + property.options.timeout : deadline)))
      for (const run of runs.filter(({ property }) => !property.options.async && !property.options.timeout)) {
        await this.check(run, record, deadline)
      }
      for (const run of runs.filter(({ property }) => !property.options.async && property.options.timeout)) {
        await this.check(run, record, Date.now() + run.property.options.timeout)
      }
    } finally {
      this.running = false
    }

    runs.filter(({ property }) => property.options.async).forEach(run => this.checkAsync(run, record))
    properties.history.push(step)
    this.throwFailure()
  }

  async when(property, record, deadline) {
    const { when } = property.options
    if (!when) return [{ property, when: true }]
    const context = { step: record.step, url: record.path, I: this.I, helper: this.helper }
    const { value, error } = await this.attempt(property, () => when(context), deadline - Date.now(), this.limit(property))
    if (error) await this.report(property, record, error, false)
    if (error || !value) return []
    if (!Array.isArray(value)) return [{ property, when: value }]
    return value.map((item, index) => ({ property, when: item, item: index + 1 }))
  }

  limit(property) {
    return property.options.timeout || this.options.checkTimeout
  }

  async check({ property, when, item }, record, deadline, background = false) {
    const limit = this.limit(property)
    const context = { when, I: background ? this.noI : this.I, helper: this.helper, step: record.step, before: record.before[property.name], history: properties.history }
    const check = () => property.options.check(context)
    const run = () =>
      background
        ? withTimeout(Promise.resolve().then(check), deadline - Date.now(), limit).then(
            () => ({}),
            error => ({ error }),
          )
        : this.attempt(property, check, deadline - Date.now(), limit)
    let error
    for (let attempt = 0; attempt <= property.options.retry; attempt++) {
      ;({ error } = await run())
      if (!error) break
    }
    await this.result(property, record, error, item)
  }

  checkAsync(run, record) {
    const promise = this.check(run, record, Date.now() + this.limit(run.property), true)
    this.pending.add(promise)
    promise.then(() => this.pending.delete(promise))
    return promise
  }

  async attempt(property, fn, ms, limit) {
    if (ms <= 0) return { error: timeoutError(limit) }
    const metaStep = new PropertyStep(property.name)
    const steps = this.test?.steps
    const mark = steps?.length
    const level = output.level()
    const autoRetries = store.autoRetries
    if (!store.debugMode) output.level(0)
    store.autoRetries = false
    recorder.session.start('property')
    try {
      const run = async () => {
        const value = await metaStep.run(async () => fn())
        await recorder.promise()
        return value
      }
      const value = await withTimeout(run(), ms, limit)
      steps?.splice(mark)
      return { value }
    } catch (error) {
      metaStep.status = 'failed'
      if (error instanceof TimeoutError) recorder.session.start('property')
      return { error }
    } finally {
      recorder.session.catch(() => {})
      recorder.session.restore('property')
      store.autoRetries = autoRetries
      output.level(level)
    }
  }

  async result(property, record, error, item) {
    properties.count(property.name, !error ? 'passed' : this.isViolation(error) ? 'violated' : 'errors')
    if (error) await this.report(property, record, error, this.isViolation(error), item)
  }

  isViolation(err) {
    return this.stepErrors.has(err) || err instanceof TimeoutError || err instanceof AssertionFailedError || /AssertionError/.test(err?.name)
  }

  async report(property, record, error, violation, item) {
    const message = (item ? `#${item}: ` : '') + ((error?.inspect ? error.inspect() : error?.message) || String(error))
    const entry = {
      property: property.name,
      file: property.file,
      severity: violation ? property.options.severity : 'error',
      message,
      test: this.test?.parent ? this.test.fullTitle() : this.test?.title,
      step: { index: record.index, code: record.step.toCode(), url: record.path },
    }
    if (violation && this.options.screenshots) entry.screenshot = await this.screenshot(record)
    if (violation) {
      output.print(' '.repeat(3), output.colors.yellow(`⚠ property "${property.name}": ${message}`))
      this.test?.addNote?.('property', `${property.name}: ${message}`)
    } else {
      output.print(' '.repeat(3), output.colors.red(`✖ property "${property.name}" error: ${message}`))
    }
    properties.report(entry, violation)
    if (violation && entry.severity === 'error' && this.options.failOn === 'test') {
      this.failure ||= new Error(`Property "${property.name}" violated: ${message}`)
    }
  }

  throwFailure() {
    if (!this.failure) return
    const failure = this.failure
    this.failure = null
    throw failure
  }

  async currentUrl() {
    try {
      return (await this.helper?.grabCurrentUrl()) || null
    } catch {
      return null
    }
  }

  async screenshot(record) {
    if (!this.helper?.saveScreenshot || !this.test) return
    const fileName = `property.${clearString(this.test.title)}.${record.index}.png`
    try {
      await this.helper.saveScreenshot(fileName)
      return path.relative(store.codeceptDir || '.', path.join(store.outputDir, fileName))
    } catch (err) {
      output.debug(`properties: screenshot failed: ${err.message}`)
    }
  }

  partFiles() {
    if (!fs.existsSync(store.outputDir)) return []
    return fs
      .readdirSync(store.outputDir)
      .filter(name => name.startsWith(PART_PREFIX))
      .map(name => path.join(store.outputDir, name))
  }

  allResult() {
    if (!isMainThread) {
      fs.mkdirSync(store.outputDir, { recursive: true })
      const { violations, errors, coverage } = properties
      fs.writeFileSync(path.join(store.outputDir, `${PART_PREFIX}${process.pid}.${threadId}.json`), JSON.stringify({ violations, errors, coverage }))
      return
    }
    if (store.workerMode) return
    this.summary()
  }

  workersResult() {
    for (const file of this.partFiles()) {
      try {
        properties.merge(JSON.parse(fs.readFileSync(file, 'utf8')))
      } catch {}
      fs.unlinkSync(file)
    }
    this.summary()
  }

  summary() {
    if (!properties.list.size) return
    const results = properties.results()
    fs.mkdirSync(store.outputDir, { recursive: true })
    fs.writeFileSync(path.join(store.outputDir, this.options.outputFile), JSON.stringify(results, null, 2))

    const { print, colors } = output
    const coverage = Object.entries(results.coverage)
    const failed = results.violations.some(violation => violation.severity === 'error')
    print()
    print(colors.bold('Properties:'), `${coverage.length} properties, ${results.violations.length} violations, ${results.errors.length} errors`)
    for (const violation of results.violations) {
      const color = violation.severity === 'error' ? colors.yellow : colors.gray
      print(color(`  ⚠ ${violation.property}`), colors.gray(`${violation.count}× in ${violation.tests.length} test(s)${violation.step?.url ? ` at ${violation.step.url}` : ''}`))
      print(`      ${violation.message}`)
    }
    for (const error of results.errors) print(colors.red(`  ✖ ${error.property}`), colors.gray(error.message))
    for (const [name, stats] of coverage) {
      if (!stats.exercised) print(colors.gray(`  - ${name}: never exercised`))
      else if (stats.violated || stats.errors || output.level() >= 3) {
        print(colors.gray(`  ${name}: exercised ${stats.exercised}, passed ${stats.passed}, violated ${stats.violated}, errors ${stats.errors}`))
      }
    }
    if (this.options.failOn === 'run' && failed) {
      print(colors.red('Properties were violated, failing the run'))
      process.exitCode = 1
    }
  }
}

function withTimeout(promise, ms, limit) {
  let timer
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(timeoutError(limit)), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

function timeoutError(limit) {
  return new TimeoutError(`property check timed out after ${limit}ms`)
}

function pathOf(url) {
  try {
    return new URL(url).pathname
  } catch {
    return url
  }
}
