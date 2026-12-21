import path from 'path'
import { pathToFileURL } from 'url'
import { globSync } from 'glob'
import { minimatch } from 'minimatch'
import event from './event.js'
import store from './store.js'
import { empty } from './assert/empty.js'

class Property {
  constructor(name, skipped = false) {
    if (!name) throw new Error('Property needs a name')
    this.name = name
    this.skipped = skipped
    this.file = properties.file
    this.options = { severity: 'error', retry: 0 }
    properties.declared.add(this)
  }

  when(fn) {
    this.options.when = fn
    return this
  }

  url(globs) {
    this.options.url = [globs].flat()
    return this
  }

  before(fn) {
    this.options.before = fn
    return this
  }

  timeout(ms) {
    this.options.timeout = ms
    return this
  }

  async() {
    this.options.async = true
    return this
  }

  retry(times) {
    this.options.retry = times
    return this
  }

  warning() {
    this.options.severity = 'warning'
    return this
  }

  check(fn) {
    this.options.check = fn
    properties.add(this)
    return this
  }

  matches(step, path = null) {
    const { when, url } = this.options
    if (url && path != null && !url.some(glob => minimatch(path, glob))) return false
    return !when || !!when(step)
  }
}

class History {
  constructor(limit) {
    this.limit = limit
    this.steps = []
  }

  push(step) {
    this.steps.push(step)
    if (this.steps.length > this.limit) this.steps.shift()
  }

  last(n = 1) {
    return this.steps.slice(-n)
  }

  find(fn) {
    return this.steps.findLast(fn)
  }

  filter(fn) {
    return this.steps.filter(fn)
  }
}

class Properties {
  constructor() {
    this.list = new Map()
    this.declared = new Set()
    this.file = null
    this.historyLimit = 50
    this.violations = []
    this.errors = []
    this.coverage = {}
    this.reset()
  }

  add(property) {
    this.declared.delete(property)
    if (property.skipped) return
    if (this.list.has(property.name)) throw new Error(`Property "${property.name}" is declared twice`)
    this.list.set(property.name, property)
    this.coverage[property.name] = { exercised: 0, passed: 0, violated: 0, errors: 0 }
  }

  async load(patterns, dir = store.codeceptDir || '.') {
    const files = [patterns].flat().flatMap(pattern => globSync(pattern, { cwd: dir, absolute: true }))
    for (const file of files.sort()) {
      this.file = path.relative(dir, file)
      await import(pathToFileURL(file).href)
    }
    this.file = null
    const unfinished = [...this.declared].filter(property => !property.skipped)
    this.declared.clear()
    if (unfinished.length) throw new Error(`Property "${unfinished[0].name}" has no .check()`)
    return [...this.list.values()]
  }

  select({ skip = [], only = [] } = {}) {
    skip = [skip].flat()
    only = [only].flat()
    for (const name of this.list.keys()) {
      if (!skip.includes(name) && (!only.length || only.includes(name))) continue
      this.list.delete(name)
      delete this.coverage[name]
    }
  }

  onViolation(fn) {
    event.dispatcher.on(event.property.violation, fn)
  }

  count(name, outcome) {
    const stats = (this.coverage[name] ||= { exercised: 0, passed: 0, violated: 0, errors: 0 })
    stats.exercised++
    stats[outcome]++
  }

  report(record, violation = true) {
    if (!violation) {
      this.errors.push(record)
      this.errorCounts[record.property] = (this.errorCounts[record.property] || 0) + 1
      return event.emit(event.property.error, record)
    }
    this.violations.push(record)
    if (record.severity === 'error') this.failures.push(record)
    event.emit(event.property.violation, record)
  }

  merge({ violations = [], errors = [], coverage = {} }) {
    this.violations.push(...violations)
    this.errors.push(...errors)
    for (const [name, stats] of Object.entries(coverage)) {
      const total = (this.coverage[name] ||= { exercised: 0, passed: 0, violated: 0, errors: 0 })
      for (const key of Object.keys(total)) total[key] += stats[key] || 0
    }
  }

  results() {
    const grouped = new Map()
    for (const violation of this.violations) {
      const key = [violation.property, violation.message, violation.step?.url].join('\n')
      const entry = grouped.get(key) || { ...violation, count: 0, tests: [] }
      entry.count++
      if (violation.test && !entry.tests.includes(violation.test)) entry.tests.push(violation.test)
      grouped.set(key, entry)
    }
    return { violations: [...grouped.values()], errors: this.errors, coverage: this.coverage }
  }

  reset() {
    this.history = new History(this.historyLimit)
    this.failures = []
    this.errorCounts = {}
  }

  noErrors() {
    const failures = this.failures.map(failure => `${failure.property}: ${failure.message}`)
    this.failures = []
    empty('property violations').assert(failures)
  }
}

const properties = new Properties()

function define(name) {
  return new Property(name)
}

define.skip = name => new Property(name, true)

export { define as Property, properties }
