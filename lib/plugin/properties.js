import { AssertionError } from 'assert'
import fs from 'fs'
import path from 'path'
import { isMainThread, threadId } from 'worker_threads'
import { minimatch } from 'minimatch'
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
  skip: [],
  only: [],
  failOn: 'none',
  checkTimeout: 1000,
  history: 50,
  screenshots: true,
  outputFile: 'properties.json',
}

const FAIL_ON = ['none', 'test', 'run']
const NON_ACTING = /^(see|dontSee|grab|wait)/
const READ_ONLY = /^(see|dontSee|grab|wait.|expect)/
const PART_PREFIX = 'properties.part.'

/**
 * Checks properties — rules about the application written once in `./properties/*.js` — after every acting step of every test.
 * A property observes the page with ordinary CodeceptJS commands (`I.see*`, `I.dontSee*`, `I.grab*`, `I.wait*`)
 * or with any assertion library, and reports violations without failing the test.
 *
 * ```js
 * // properties/dialogs.js
 * Property('Escape closes an open dialog')
 *   .when(step => step.name === 'pressKey' && step.args[0] === 'Escape')
 *   .before(async ({ I }) => ({ dialogs: await I.grabNumberOfVisibleElements({ role: 'dialog' }) }))
 *   .check(({ I, before }) => {
 *     if (!before.dialogs) return
 *     I.dontSeeElement({ role: 'dialog' })
 *   })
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
 *     failOn: 'none',
 *   }
 * }
 * ```
 *
 * * `specs` — glob(s) of property files. Default: `./properties/*.js`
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
 * Network, page errors, console errors, native dialogs and popups in `step` are collected by Playwright.
 *
 * Read more in [Property-Based Testing](https://codecept.io/property-based-testing/).
 *
 * CLI examples:
 *
 * ```
 * npx codeceptjs run -p properties
 * npx codeceptjs run -p properties:failOn=test
 * npx codeceptjs run -p properties:specs=./checks/*.js
 * ```
 */
export default async function (config = {}) {
  const options = { ...defaultConfig, ...config, ...parsePluginArgs(config._args) }
  options.checkTimeout = Number(options.checkTimeout)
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

class StepRecord {
  constructor(step, index, previousUrl) {
    this.name = step.name
    this.args = step.args
    this.code = step.toCode()
    this.element = null
    this.url = null
    this.path = null
    this.previousUrl = previousUrl
    this.requests = []
    this.responses = []
    this.pageErrors = []
    this.consoleErrors = []
    this.dialogs = []
    this.popups = []
    this.source = 'test'
    this.index = index
    this.before = {}
    Object.defineProperty(this, 'waiters', { value: [] })
  }

  collect(kind, data) {
    this[kind]?.push(data)
    if (kind !== 'responses') return
    for (const waiter of this.waiters.filter(waiter => matchResponse(data, waiter.match))) waiter.resolve(data)
  }

  until(deadline) {
    return Object.create(this, { deadline: { value: deadline } })
  }

  waitForResponse(match, ms = this.deadline - Date.now()) {
    const found = this.responses.find(response => matchResponse(response, match))
    if (found) return Promise.resolve(found)
    return new Promise((resolve, reject) => {
      const waiter = { match }
      const timer = setTimeout(() => {
        this.waiters.splice(this.waiters.indexOf(waiter), 1)
        reject(new AssertionError({ message: `no response matching ${describeMatch(match)} within ${ms}ms` }))
      }, ms)
      waiter.resolve = response => {
        clearTimeout(timer)
        this.waiters.splice(this.waiters.indexOf(waiter), 1)
        resolve(response)
      }
      this.waiters.push(waiter)
    })
  }
}

class PropertyRunner {
  constructor(options) {
    this.options = options
    this.helper = null
    this.test = null
    this.running = false
    this.records = new Map()
    this.listening = new Set()
    this.pending = new Set()
    this.stepErrors = new WeakSet()
    this.failure = null
    this.lastUrl = null
    this.index = 0
  }

  listen() {
    const on = (name, fn) => event.dispatcher.on(name, fn)
    on(event.test.started, test => this.start(test))
    on(event.step.before, step => this.isActing(step) && this.scheduleBefore(step))
    on(event.step.started, step => this.isActing(step) && this.listening.add(this.record(step)))
    on(event.step.after, step => this.isActing(step) && recorder.add('properties: check', () => this.afterStep(step)))
    on(event.step.failed, (step, err) => this.stepFailed(step, err))
    event.dispatcher.prependListener(event.test.after, () => this.finish())
    on(event.all.result, () => this.allResult())
    on(event.workers.before, () => this.partFiles().forEach(file => fs.unlinkSync(file)))
    on(event.workers.result, () => this.workersResult())
  }

  stepFailed(step, err) {
    if (this.running) return err instanceof Object && this.stepErrors.add(err)
    this.listening.delete(this.records.get(step))
    this.records.delete(step)
  }

  isActing(step) {
    return !!this.test && !this.running && !store.dryRun && properties.list.size > 0 && typeof step.helper === 'object' && !!step.helper && !NON_ACTING.test(step.name)
  }

  start(test) {
    this.test = test
    this.index = 0
    this.lastUrl = null
    this.failure = null
    this.records.clear()
    properties.reset()
    this.helper ||= getBrowserHelper()
    this.I ||= this.actor(true)
    this.noI ||= this.actor(false)
    this.helper?._propertyListen?.((kind, data) => this.listening.forEach(record => record.collect(kind, data)))
  }

  finish() {
    if (!this.test) return
    recorder.add('properties: finish', async () => {
      await Promise.allSettled([...this.pending])
      this.helper?._propertyUnlisten?.()
      this.test = null
      this.listening.clear()
      this.records.clear()
    })
  }

  record(step) {
    if (!this.records.has(step)) this.records.set(step, new StepRecord(step, ++this.index, this.lastUrl))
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
        for (const property of withBefore.filter(property => this.applies(property, record))) {
          const limit = this.limit(property)
          const { value, error } = await this.attempt(property, () => property.options.before({ I: this.I, step: record }), limit, limit)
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
    record.element = step.element
    record.url = await this.currentUrl()
    record.path = pathOf(record.url)
    this.lastUrl = record.url
    this.throwFailure()

    const matching = this.active().filter(property => this.applies(property, record))
    const deadline = Date.now() + this.options.checkTimeout
    this.running = true
    try {
      for (const property of matching.filter(property => !property.options.async && !property.options.timeout)) {
        await this.check(property, record, deadline)
      }
      for (const property of matching.filter(property => !property.options.async && property.options.timeout)) {
        await this.check(property, record, Date.now() + property.options.timeout)
      }
    } finally {
      this.running = false
    }

    const asyncChecks = matching.filter(property => property.options.async).map(property => this.checkAsync(property, record))
    properties.history.push(record)
    Promise.allSettled(asyncChecks).then(() => this.listening.delete(record))
    this.throwFailure()
  }

  applies(property, record) {
    try {
      return property.matches(record)
    } catch (err) {
      this.report(property, record, err, false)
      return false
    }
  }

  limit(property) {
    return property.options.timeout || this.options.checkTimeout
  }

  async check(property, record, deadline, background = false) {
    const limit = this.limit(property)
    const context = { I: background ? this.noI : this.I, step: record.until(deadline), before: record.before[property.name], history: properties.history }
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
    await this.result(property, record, error)
  }

  checkAsync(property, record) {
    const promise = this.check(property, record, Date.now() + this.limit(property), true)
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

  async result(property, record, error) {
    properties.count(property.name, !error ? 'passed' : this.isViolation(error) ? 'violated' : 'errors')
    if (error) await this.report(property, record, error, this.isViolation(error))
  }

  isViolation(err) {
    return this.stepErrors.has(err) || err instanceof TimeoutError || err instanceof AssertionFailedError || /AssertionError/.test(err?.name)
  }

  async report(property, record, error, violation) {
    const message = (error?.inspect ? error.inspect() : error?.message) || String(error)
    const entry = {
      property: property.name,
      file: property.file,
      severity: violation ? property.options.severity : 'error',
      message,
      test: this.test?.parent ? this.test.fullTitle() : this.test?.title,
      source: record.source,
      step: { index: record.index, code: record.code, url: record.path },
    }
    if (violation && this.options.screenshots) entry.screenshot = await this.screenshot(record)
    if (violation) {
      output.print(' '.repeat(3), output.colors.yellow(`⚠ property "${property.name}": ${message}`))
      this.test?.addNote?.('property', `${property.name}: ${message}`)
    } else {
      output.print(' '.repeat(3), output.colors.red(`✖ property "${property.name}" error: ${message}`))
    }
    properties.report(entry, violation)
    if (violation && entry.severity === 'error' && this.options.failOn === 'test' && record.source === 'test') {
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

function matchResponse(response, match) {
  if (typeof match === 'function') return !!match(response)
  return Object.entries(match || {}).every(([key, globs]) => [globs].flat().some(glob => minimatch(String(response[key]), String(glob))))
}

function describeMatch(match) {
  return typeof match === 'function' ? 'function' : JSON.stringify(match)
}
