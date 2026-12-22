import fs from 'fs'
import path from 'path'
import os from 'os'
import { isMainThread } from 'worker_threads'
import { mkdirp } from 'mkdirp'
import { DOMImplementation, XMLSerializer } from '@xmldom/xmldom'

import event from '../event.js'
import store from '../store.js'
import output from '../output.js'
import { parsePluginArgs } from '../utils/pluginParser.js'

const defaultConfig = {
  outputName: 'report.xml',
  output: null,
  testGroupName: 'CodeceptJS',
  attachSteps: true,
  attachMeta: true,
  stepsInFailure: true,
}

const INVALID_XML_CHARS = new RegExp('[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\uFFFE\\uFFFF]', 'g')

/**
 *
 * Generates a JUnit-compatible XML report after a test run.
 *
 * Unlike Mocha's `mocha-junit-reporter`, this plugin understands CodeceptJS steps and substeps.
 * For every `<testcase>` it includes:
 *
 * * `<properties>` — the test's meta information: every `meta` key from `Scenario('...', { meta })`, plus its `tags` and `retries`
 * * `<system-out>` — an indented step/substep log (substeps are nested under their meta step); only failed steps are marked
 * * `<failure>` — for failed tests: the error message, type, stack trace and (optionally) the step trace
 *
 * The produced file is consumable by Jenkins, GitLab CI, CircleCI, GitHub Actions test reporters, etc.
 *
 * #### Configuration
 *
 * ```js
 * "plugins": {
 *    "junitReporter": {
 *      "enabled": true
 *    }
 *  }
 * ```
 *
 * Possible config options:
 *
 * * `outputName`: file name for the report. Default: `report.xml`.
 * * `output`: directory where the report is stored, relative to the project root. Default: the `output` directory. With `run-workers` and `multiple` runs, each run writes its own report into its run folder (e.g. `output/dev_chromium1`) and this option is ignored.
 * * `testGroupName`: value of the `name` attribute on the root `<testsuites>` element. Default: `CodeceptJS`.
 * * `attachMeta`: add the test's meta information (`meta` keys, `tags`, `retries`) as `<properties>`. Default: true.
 * * `attachSteps`: add the step/substep log as `<system-out>`. Default: true.
 * * `stepsInFailure`: append the step trace to the `<failure>` body. Default: true.
 *
 * CLI examples:
 *
 * ```
 * npx codeceptjs run -p junitReporter
 * npx codeceptjs run -p junitReporter:outputName=junit.xml
 * ```
 *
 * > ℹ When running with `run-workers`, steps are serialized between processes and substep nesting is flattened.
 *
 * > ℹ When running with `run-rerun`, the report shows the last run.
 *
 * @param {*} config
 */
export default function (config = {}) {
  config = Object.assign({}, defaultConfig, config, parsePluginArgs(config._args))

  let written = false
  const hookFailures = []

  // `run-rerun` starts every run with this event, the report shows the last run
  event.dispatcher.on(event.all.before, () => {
    written = false
    hookFailures.length = 0
  })

  // a failed Before hook fails its test, the other hooks get their own testcase
  event.dispatcher.on(event.hook.failed, hook => {
    if (!hook || !['BeforeSuite', 'AfterSuite', 'After'].includes(hook.hookName)) return
    const err = hook.err || hook.error
    if (!err) return
    const runnable = hook.ctx && hook.ctx.test
    // Under run-workers, hook.ctx is absent — the failure arrives as the
    // plain object from Hook.simplify() in the main process instead of a
    // live Hook instance. Fall back to the suiteTitle/suiteFile/suiteTags
    // simplify() carries across the worker boundary so the failure still
    // groups under its real suite instead of the "Tests" fallback.
    let suite = runnable && runnable.parent
    if (!suite && hook.suiteTitle) {
      suite = { title: hook.suiteTitle, file: hook.suiteFile, tags: hook.suiteTags }
    }
    hookFailures.push({
      title: hook.title || `${hook.hookName} hook failed`,
      state: 'failed',
      err,
      parent: suite,
      file: (runnable && runnable.file) || (suite && suite.file),
      tags: (suite && suite.tags) || [],
      meta: {},
      steps: [],
      duration: (runnable && runnable.duration) || 0,
      outputDir: hook.outputDir,
    })
  })

  const writeReport = result => {
    if (written) return
    if (!result || !Array.isArray(result.tests)) return
    if (!isMainThread) return
    written = true

    const runDirs = [...new Set(result.tests.map(test => test.outputDir).filter(Boolean))]
    if (runDirs.length) {
      for (const dir of runDirs) {
        const runResult = { tests: result.tests.filter(test => test.outputDir === dir), stats: result.stats }
        const runHookFailures = hookFailures.filter(hf => hf.outputDir === dir)
        saveXml(dir, buildXml(runResult, config, runHookFailures))
      }
      return
    }

    const dir = config.output ? path.resolve(store.codeceptDir || process.cwd(), config.output) : store.outputDir || process.cwd()
    saveXml(dir, buildXml(result, config, hookFailures))
  }

  const saveXml = (dir, xml) => {
    mkdirp.sync(dir)
    const file = path.join(dir, config.outputName)

    fs.writeFileSync(file, xml)
    output.plugin('junitReporter', `JUnit report saved to ${file}`)
  }

  event.dispatcher.on(event.all.result, writeReport)
  event.dispatcher.on(event.workers.result, writeReport)
}

function buildXml(result, config, hookFailures = []) {
  const doc = new DOMImplementation().createDocument(null, null, null)
  const failureKey = (suiteTitle, message) => `${suiteTitle || ''}::${String(message || '').replace(/\s+/g, ' ').trim()}`
  const hookFailureKeys = new Set(hookFailures.map(hf => failureKey(hf.parent && hf.parent.title, hf.err && hf.err.message)))
  // a failed hook adds its error to all tests of its suite: the hook stands for the tests that did not pass or get skipped
  const carriesHookError = test => hookFailureKeys.has(failureKey(test.parent && test.parent.title, test.err && test.err.message))
  const tests = result.tests.filter(test => test.state === 'passed' || isSkipped(test) || !carriesHookError(test))
  const allTests = tests.concat(hookFailures)
  const suites = groupBySuite(allTests)

  const root = doc.createElement('testsuites')
  setAttr(root, 'name', config.testGroupName)
  setAttr(root, 'tests', allTests.length)
  setAttr(root, 'failures', countFailed(allTests))
  setAttr(root, 'skipped', countSkipped(allTests))
  setAttr(root, 'errors', 0)
  setAttr(root, 'time', toSeconds(sumDuration(allTests)))
  setAttr(root, 'timestamp', toIso(result.stats && result.stats.start))
  doc.appendChild(root)

  suites.forEach((tests, index) => {
    const suite = tests[0] && tests[0].parent
    const suiteName = (suite && suite.title) || 'Tests'
    const suiteFile = (suite && suite.file) || (tests[0] && tests[0].file) || ''

    const suiteEl = doc.createElement('testsuite')
    setAttr(suiteEl, 'name', suiteName)
    setAttr(suiteEl, 'id', index)
    setAttr(suiteEl, 'tests', tests.length)
    setAttr(suiteEl, 'failures', countFailed(tests))
    setAttr(suiteEl, 'skipped', countSkipped(tests))
    setAttr(suiteEl, 'errors', 0)
    setAttr(suiteEl, 'time', toSeconds(sumDuration(tests)))
    setAttr(suiteEl, 'timestamp', toIso(suite && suite.startedAt))
    setAttr(suiteEl, 'hostname', os.hostname())
    if (suiteFile) setAttr(suiteEl, 'file', suiteFile)
    root.appendChild(suiteEl)

    for (const test of tests) {
      suiteEl.appendChild(buildTestCase(doc, test, suiteName, config))
    }
  })

  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(doc) + '\n'
}

function buildTestCase(doc, test, suiteName, config) {
  const testEl = doc.createElement('testcase')
  setAttr(testEl, 'name', test.title || '(no title)')
  setAttr(testEl, 'classname', suiteName)
  setAttr(testEl, 'time', toSeconds(test.duration || 0))
  const file = test.file || (test.parent && test.parent.file)
  if (file) setAttr(testEl, 'file', file)

  if (config.attachMeta) {
    const properties = metaProperties(test)
    if (properties.length) {
      const propertiesEl = doc.createElement('properties')
      for (const [name, value] of properties) {
        const prop = doc.createElement('property')
        setAttr(prop, 'name', name)
        setAttr(prop, 'value', value)
        propertiesEl.appendChild(prop)
      }
      testEl.appendChild(propertiesEl)
    }
  }

  const flat = flattenSteps(Array.isArray(test.steps) ? test.steps : [])

  if (isSkipped(test)) {
    const skipped = doc.createElement('skipped')
    const reason = skipReason(test)
    if (reason) setAttr(skipped, 'message', reason)
    testEl.appendChild(skipped)
  } else if (isFailed(test)) {
    const err = test.err || {}
    const failure = doc.createElement('failure')
    setAttr(failure, 'message', err.message || 'Test failed')
    setAttr(failure, 'type', err.name || 'Error')
    let body = err.stack || err.message || 'Test failed'
    if (config.stepsInFailure && flat.length) {
      body += '\n\nSteps:\n' + flat.map(stepLogLine).join('\n')
    }
    failure.appendChild(doc.createTextNode(cleanText(body)))
    testEl.appendChild(failure)
  }

  if (config.attachSteps && flat.length) {
    const out = doc.createElement('system-out')
    out.appendChild(doc.createTextNode(cleanText(flat.map(stepLogLine).join('\n'))))
    testEl.appendChild(out)
  }

  return testEl
}

function metaProperties(test) {
  const props = []
  const meta = test.meta || {}
  for (const key of Object.keys(meta)) {
    if (meta[key] === undefined || meta[key] === null) continue
    props.push([key, stringifyMeta(meta[key])])
  }
  if (Array.isArray(test.tags) && test.tags.length) {
    props.push(['tags', test.tags.join(' ')])
  }
  if (test.retries > 0 || test.retryNum > 0) {
    props.push(['retries', String(test.retryNum || test.retries)])
  }
  return props
}

function stringifyMeta(value) {
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  try {
    return JSON.stringify(value)
  } catch (err) {
    return String(value)
  }
}

function flattenSteps(steps) {
  const out = []
  let prevChain = []

  for (const step of steps) {
    const chain = metaChain(step)

    let common = 0
    while (common < chain.length && common < prevChain.length && chain[common].key === prevChain[common].key) common++

    for (let d = common; d < chain.length; d++) {
      out.push({ depth: d, step: chain[d].step })
    }
    out.push({ depth: chain.length, step })
    prevChain = chain
  }

  return out
}

function metaChain(step) {
  const chain = []
  let meta = step && step.metaStep
  while (meta) {
    chain.unshift({ step: meta, key: meta })
    meta = meta.metaStep
  }
  if (!chain.length && step && step.parent && step.parent.title) {
    chain.push({ step: { title: step.parent.title, status: step.status }, key: `meta:${step.parent.title}` })
  }
  return chain
}

function stepLogLine(entry) {
  const indent = '  '.repeat(entry.depth)
  const mark = entry.step && entry.step.status === 'failed' ? '[FAILED] ' : ''
  return `${indent}${mark}${stepText(entry.step)} (${stepDuration(entry.step)}ms)`
}

function stepText(step) {
  if (step && typeof step.toString === 'function' && step.toString !== Object.prototype.toString) return step.toString()
  return (step && step.title) || 'step'
}

function stepDuration(step) {
  if (!step) return 0
  if (typeof step.duration === 'number' && step.duration >= 0) return step.duration
  if (step.startTime && step.endTime) return Math.max(0, step.endTime - step.startTime)
  return 0
}

function groupBySuite(tests) {
  const groups = []
  const byKey = new Map()
  for (const test of tests) {
    const key = test.parent ? `${test.parent.title}\0${test.parent.file || test.file || ''}` : test
    if (!byKey.has(key)) {
      const list = []
      byKey.set(key, list)
      groups.push(list)
    }
    byKey.get(key).push(test)
  }
  return groups
}

function skipReason(test) {
  if (test.opts && test.opts.skipInfo && test.opts.skipInfo.message) return test.opts.skipInfo.message
  if (test.meta && test.meta.skipReason) return test.meta.skipReason
  return ''
}

// a test without a state did not finish: its Before hook or the After hook of an earlier test failed
function isFailed(test) {
  return test.state === 'failed' || (!test.state && !!test.err)
}

function isSkipped(test) {
  return test.state === 'skipped' || test.state === 'pending'
}

function countFailed(tests) {
  return tests.filter(isFailed).length
}

function countSkipped(tests) {
  return tests.filter(isSkipped).length
}

function sumDuration(tests) {
  return tests.reduce((sum, t) => sum + (t.duration || 0), 0)
}

function toSeconds(ms) {
  return (Math.max(0, ms) / 1000).toFixed(3)
}

function toIso(value) {
  const date = value ? new Date(value) : new Date()
  return Number.isNaN(date.getTime()) ? new Date().toISOString() : date.toISOString()
}

function cleanText(text) {
  return String(text == null ? '' : text).replace(INVALID_XML_CHARS, '')
}

function setAttr(el, name, value) {
  el.setAttribute(name, cleanText(value))
}
