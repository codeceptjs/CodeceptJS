import path from 'path'
import { mkdirp } from 'mkdirp'
import merge from 'lodash.merge'
import { getTestRoot } from '../command/utils.js'
import { deepClone, replaceValueDeep, tryOrDefault } from '../utils.js'
import { createRuns } from '../command/run-multiple/collection.js'
import { convertFilesToTestUids } from './distributor.js'

/**
 * Removes non-serializable helper functions (e.g. WebDriver customLocatorStrategies)
 * from a config copy before JSON serialization for worker threads.
 */
function stripNonSerializableHelpers(config) {
  if (!config?.helpers) return { ...config }

  const helpers = { ...config.helpers }
  for (const helperName of Object.keys(helpers)) {
    const helperConfig = helpers[helperName]
    if (helperConfig && helperConfig.customLocatorStrategies !== undefined) {
      helpers[helperName] = { ...helperConfig }
      delete helpers[helperName].customLocatorStrategies
    }
  }
  return { ...config, helpers }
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

  if (overriddenConfig.gherkin && workerConfig.gherkin?.features) {
    overriddenConfig.gherkin.features = workerConfig.gherkin.features
  }

  return overriddenConfig
}

/**
 * Updates mocha-junit-reporter output path to be scoped under a run folder without mutating shared config.
 */
function applyRunJunitReportPath(runConfig, baseMochaFile, runFolderName) {
  if (typeof baseMochaFile !== 'string') return
  const junitOptions = runConfig.mocha?.reporterOptions?.['mocha-junit-reporter']?.options
  if (!junitOptions) return

  const parts = baseMochaFile.split(path.sep)
  const xmlIndex = parts.findIndex(item => item.includes('.xml'))
  if (xmlIndex >= 0) {
    parts.splice(xmlIndex, 0, runFolderName)
    junitOptions.mochaFile = parts.join(path.sep)
  }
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

    const oldConfig = tryOrDefault(() => JSON.parse(this.options.override || '{}'), {})
    const cleanedOld = stripNonSerializableHelpers(oldConfig)
    const cleanedNew = stripNonSerializableHelpers(config)

    // Deep merge preserves base helpers while letting newer overrides win
    const merged = merge({}, cleanedOld, cleanedNew)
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
    if (override) {
      const parsedOverride = typeof override === 'string' ? tryOrDefault(() => JSON.parse(override), null) : override
      if (parsedOverride && typeof parsedOverride === 'object') {
        this.addConfig(parsedOverride)
      }
    }
  }
}

/**
 * Materializes WorkerObject instances from test groups and optional `multiple` run selections.
 */
export function createWorkerObjects(testGroups, config, testRoot, options, selectedRuns) {
  const effectiveRuns = options?.all && config.multiple ? Object.keys(config.multiple) : selectedRuns

  if (!effectiveRuns?.length || !config.multiple) {
    return testGroups.map((tests, index) => {
      const workerObj = new WorkerObject(index)
      workerObj.addConfig(config)
      workerObj.addTests(tests)
      workerObj.setTestRoot(testRoot)
      workerObj.addOptions(options)
      return workerObj
    })
  }

  const baseOutputFolder = config.output
  const baseJunitFile = config.mocha?.reporterOptions?.['mocha-junit-reporter']?.options?.mochaFile

  const runConfigs = createRuns(effectiveRuns, config).map(run => {
    const runFolderName = run.name.replace(':', '_')
    const runConfig = buildOverriddenConfig(run.getConfig(), config)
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
      workerObj.addOptions(options)
      workerObj.runOutputDir = path.resolve(testRoot, runConfig.output)
      mkdirp.sync(workerObj.runOutputDir)
      workers.push(workerObj)
    }
  }

  return workers
}
