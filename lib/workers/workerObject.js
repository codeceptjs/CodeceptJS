import path from 'path'
import { mkdirp } from 'mkdirp'
import merge from 'lodash.merge'
import { getTestRoot } from '../command/utils.js'
import { deepClone, replaceValueDeep, tryOrDefault } from '../utils.js'
import { createRuns } from '../command/run-multiple/collection.js'
import { convertFilesToTestUids } from './distributor.js'

const OMIT = Symbol('omit')

/**
 * Recursively strips non-JSON-serializable values (functions, symbols, undefined,
 * non-plain objects such as RegExp/Date, arrays containing non-serializable elements
 * like `hooks: [myHook]`, and objects whose every key is non-serializable like
 * `customLocatorStrategies`) so `JSON.stringify` never emits `null` or `{}` placeholders
 * that would clobber real values loaded by child workers.
 */
export function sanitizeConfigForJson(value, activeAncestors = new WeakSet()) {
  if (value === null) return null

  const type = typeof value
  if (type === 'boolean' || type === 'number' || type === 'string') return value
  if (type === 'function' || type === 'symbol' || type === 'undefined' || type === 'bigint') return OMIT

  if (Array.isArray(value)) {
    if (activeAncestors.has(value)) return OMIT
    activeAncestors.add(value)
    try {
      const sanitized = []
      for (const item of value) {
        const cleaned = sanitizeConfigForJson(item, activeAncestors)
        if (cleaned === OMIT) return OMIT
        sanitized.push(cleaned)
      }
      return sanitized
    } finally {
      activeAncestors.delete(value)
    }
  }

  const proto = Object.getPrototypeOf(value)
  if (proto !== Object.prototype && proto !== null) return OMIT

  if (activeAncestors.has(value)) return OMIT
  activeAncestors.add(value)
  try {
    const keys = Object.keys(value)
    if (keys.length === 0) return {}

    const result = {}
    let keptAny = false
    let omittedAny = false

    for (const key of keys) {
      const cleaned = sanitizeConfigForJson(value[key], activeAncestors)
      if (cleaned === OMIT) {
        omittedAny = true
        continue
      }
      result[key] = cleaned
      keptAny = true
    }

    if (!keptAny && omittedAny) return OMIT
    return result
  } finally {
    activeAncestors.delete(value)
  }
}

/**
 * Parses an override value (JSON string or plain object) into an object, or null if empty/invalid.
 */
export function parseConfigOverride(override) {
  if (!override) return null
  const parsed = typeof override === 'string' ? tryOrDefault(() => JSON.parse(override), null) : override
  return parsed && typeof parsed === 'object' ? parsed : null
}

/**
 * Extracts structured-clone-safe primitive options for passing in workerData.
 */
export function serializeWorkerOptions(options) {
  if (!options || typeof options !== 'object') return {}

  const result = {}
  for (const [key, value] of Object.entries(options)) {
    if (key.startsWith('_')) continue
    if (typeof value === 'function' || typeof value === 'object') continue
    result[key] = value
  }
  return result
}

/**
 * Builds a deep-cloned config with per-run browser, tests, and gherkin overrides applied.
 */
export function buildOverriddenConfig(workerConfig, baseConfig) {
  const overriddenConfig = deepClone(baseConfig)
  const browserConfig = workerConfig.browser

  if (browserConfig) {
    for (const [key, value] of Object.entries(browserConfig)) {
      overriddenConfig.helpers = replaceValueDeep(overriddenConfig.helpers, key, value)
    }
  }

  if (overriddenConfig.tests && workerConfig.tests !== undefined) {
    overriddenConfig.tests = workerConfig.tests
  }

  if (overriddenConfig.gherkin && workerConfig.gherkin?.features !== undefined) {
    overriddenConfig.gherkin.features = workerConfig.gherkin.features
  }

  return overriddenConfig
}

/**
 * Scopes mocha-junit-reporter output path under the run folder using directory and basename,
 * supporting both extensioned (e.g. `output/report.xml`) and extensionless (e.g. `output/junit-results`) paths.
 */
function applyRunJunitReportPath(runConfig, baseMochaFile, runFolderName) {
  if (typeof baseMochaFile !== 'string' || !baseMochaFile) return
  const junitOptions = runConfig.mocha?.reporterOptions?.['mocha-junit-reporter']?.options
  if (!junitOptions) return

  const dir = path.dirname(baseMochaFile)
  const fileName = path.basename(baseMochaFile)
  junitOptions.mochaFile = dir === '.' ? path.join(runFolderName, fileName) : path.join(dir, runFolderName, fileName)
}

export class WorkerObject {
  /**
   * @param {number} workerIndex - Unique 0-based index for this worker
   */
  constructor(workerIndex) {
    this.workerIndex = workerIndex
    this.serial = false
    this.options = {}
    this.tests = []
    this.testRoot = getTestRoot()
  }

  addConfig(config) {
    if (!config || typeof config !== 'object') return

    const oldConfig = parseConfigOverride(this.options.override) || {}
    const cleanedOld = sanitizeConfigForJson(oldConfig)
    const cleanedNew = sanitizeConfigForJson(config)

    // Deep merge preserves base helpers while letting newer overrides win
    const merged = merge({}, cleanedOld === OMIT ? {} : cleanedOld, cleanedNew === OMIT ? {} : cleanedNew)
    this.options.override = JSON.stringify(merged)
  }

  async addTestFiles(testGroup) {
    this.addTests(await convertFilesToTestUids(testGroup))
  }

  addTests(tests) {
    this.tests = this.tests.concat(tests)
  }

  setTestRoot(rootPath) {
    this.testRoot = getTestRoot(rootPath)
  }

  addOptions(opts) {
    if (!opts || typeof opts !== 'object') return

    const { override, ...rest } = opts
    this.options = {
      ...this.options,
      ...rest,
    }

    // Merge JSON override instead of clobbering config previously added via addConfig()
    const parsedOverride = parseConfigOverride(override)
    if (parsedOverride) {
      this.addConfig(parsedOverride)
    }
  }
}

/**
 * Materializes WorkerObject instances from test groups and optional `multiple` run selections.
 * Applies global `options.override` before deriving per-run output/report paths so run-specific paths are never clobbered.
 */
export function createWorkerObjects(testGroups, config, testRoot, options, selectedRuns) {
  const { override: rawOptionsOverride, ...workerOptions } = options || {}
  const parsedOptionsOverride = parseConfigOverride(rawOptionsOverride)
  const effectiveConfig = parsedOptionsOverride ? merge({}, config, parsedOptionsOverride) : config

  const effectiveRuns = workerOptions.all && effectiveConfig.multiple ? Object.keys(effectiveConfig.multiple) : selectedRuns

  if (!effectiveRuns?.length || !effectiveConfig.multiple) {
    return testGroups.map((tests, index) => {
      const workerObj = new WorkerObject(index)
      workerObj.addConfig(effectiveConfig)
      workerObj.addTests(tests)
      workerObj.setTestRoot(testRoot)
      workerObj.addOptions(workerOptions)
      return workerObj
    })
  }

  const baseOutputFolder = effectiveConfig.output
  const baseJunitFile = effectiveConfig.mocha?.reporterOptions?.['mocha-junit-reporter']?.options?.mochaFile

  const runConfigs = createRuns(effectiveRuns, effectiveConfig).map(run => {
    const runFolderName = run.name.replace(':', '_')
    const runConfig = buildOverriddenConfig(run.getConfig(), effectiveConfig)
    runConfig.output = `${baseOutputFolder}${path.sep}${runFolderName}`
    applyRunJunitReportPath(runConfig, baseJunitFile, runFolderName)
    return runConfig
  })

  const workers = []
  let index = 0
  for (const tests of testGroups) {
    for (const runConfig of runConfigs) {
      const workerObj = new WorkerObject(index++)
      workerObj.addConfig(runConfig)
      workerObj.addTests(tests)
      workerObj.setTestRoot(testRoot)
      workerObj.addOptions(workerOptions)
      workerObj.runOutputDir = path.resolve(testRoot, runConfig.output)
      mkdirp.sync(workerObj.runOutputDir)
      workers.push(workerObj)
    }
  }

  return workers
}
