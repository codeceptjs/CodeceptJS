import path from 'path'
import { EventEmitter } from 'events'
import { mkdirp } from 'mkdirp'
import ms from 'ms'
import merge from 'lodash.merge'
import Codecept from './codecept.js'
import Container from './container.js'
import { createOutputDir, getTestRoot } from './command/utils.js'
import { deepMerge, isFunction } from './utils.js'
import mainConfig from './config.js'
import output from './output.js'
import event from './event.js'
import recorder from './recorder.js'
import store from './store.js'
import runHook from './hooks.js'
import WebServer from './webServer.js'
import { WorkerObject, createWorkerObjects, parseConfigOverride } from './workers/workerObject.js'
import {
  collectSerialTestUids,
  convertFilesToTestUids,
  createEmptyGroups,
  distributeSuitesGreedy,
  distributeTestsRoundRobin,
  distributeTestsWithSerial,
  excludeSerialTestsFromGroups,
  withLoadedMocha,
  withoutEmptyGroups,
} from './workers/distributor.js'
import { TestStateTracker, routeWorkerEvent, tagWithRun } from './workers/eventRouter.js'
import { computeStaggerDelay, createWorkerWatchdog, scheduleAutoExit, spawnWorkerThread } from './workers/threadRunner.js'

async function initializeCodecept(configPath, options = {}, configOverrides = null) {
  const loadedConfig = await mainConfig.load(configPath || '.')
  const config = configOverrides && Object.keys(configOverrides).length > 0 ? deepMerge(loadedConfig, configOverrides) : loadedConfig
  const testRoot = getTestRoot(configPath)
  createOutputDir(config, testRoot)

  const codecept = new Codecept(config, { ...options, skipDefaultListeners: true })
  await codecept.init(testRoot)
  codecept.loadTests()

  return codecept
}

class Workers extends EventEmitter {
  /**
   * @param {number} numberOfWorkers
   * @param {object} config
   */
  constructor(numberOfWorkers, config = { by: 'test' }) {
    super()
    this.setMaxListeners(50)
    this.codeceptPromise = null
    this.codecept = null
    this.config = config
    this.numberOfWorkersRequested = numberOfWorkers
    this.options = config.options || {}
    this.errors = []
    this.numberOfWorkers = 0
    this.closedWorkers = 0
    this.workers = []
    this.testGroups = []
    this.testPool = []
    this.testPoolInitialized = false
    this.serialTests = []
    this.isPoolMode = config.by === 'pool'
    this.activeWorkers = new Map()
    this._pendingConfigOverrides = []
    this._initPromise = null
    this._testStates = new TestStateTracker()
  }

  _collectGlobalOverrides() {
    const merged = {}
    const optionsOverride = parseConfigOverride(this.options?.override)
    if (optionsOverride) {
      merge(merged, optionsOverride)
    }
    for (const override of this._pendingConfigOverrides || []) {
      merge(merged, override)
    }
    return merged
  }

  async _ensureInitialized() {
    if (this.codecept) return

    if (!this._initPromise) {
      this._initPromise = (async () => {
        const globalOverrides = this._collectGlobalOverrides()
        this.codeceptPromise = initializeCodecept(this.config.testConfig, this.options, globalOverrides)
        this.codecept = await this.codeceptPromise

        // Auto-initialize workers when none were manually spawned and either:
        // 1. A positive worker count was requested, or
        // 2. Function-based grouping was supplied (conventionally with a negative count).
        const shouldAutoInit = this.workers.length === 0 && ((Number.isInteger(this.numberOfWorkersRequested) && this.numberOfWorkersRequested > 0) || (this.numberOfWorkersRequested < 0 && isFunction(this.config.by)))

        if (shouldAutoInit) {
          await this._initWorkers(this.numberOfWorkersRequested, this.config)
        }
      })()
    }

    await this._initPromise
  }

  async _initWorkers(numberOfWorkers, config) {
    const useSingleLoadDistribution =
      !this.isPoolMode &&
      !isFunction(config.by) &&
      typeof numberOfWorkers === 'number' &&
      numberOfWorkers > 0 &&
      this.splitTestsByGroups === Workers.prototype.splitTestsByGroups &&
      this.createGroupsOfTests === Workers.prototype.createGroupsOfTests &&
      this.createGroupsOfSuites === Workers.prototype.createGroupsOfSuites &&
      this.createGroupOfSerialTests === Workers.prototype.createGroupOfSerialTests

    if (useSingleLoadDistribution) {
      const { testGroups, serialTests } = await distributeTestsWithSerial({
        files: this.codecept.testFiles,
        mochaConfig: this.codecept.config.mocha,
        options: this.options,
        codecept: this.codecept,
        by: config.by,
        workerCount: numberOfWorkers,
        serialPattern: this.options.serial || this.codecept?.config.serial,
      })
      this.testGroups = testGroups
      this.serialTests = serialTests
    } else {
      await this.splitTestsByGroups(numberOfWorkers, config)
      this.serialTests = await this.createGroupOfSerialTests()
      if (this.serialTests.length && !this.isPoolMode) {
        this.testGroups = excludeSerialTestsFromGroups(this.testGroups, this.serialTests)
      }
    }

    const testRoot = getTestRoot(config.testConfig)
    // Global overrides (options.override + pending overrideConfig) are already merged into
    // this.codecept.config before deriving per-run output paths; omit raw options.override
    // so it is never replayed over browser-scoped output directories.
    const { override: _appliedOverride, ...workerOptions } = config.options || {}

    this.workers = createWorkerObjects(this.testGroups, this.codecept.config, testRoot, workerOptions, config.selectedRuns)

    if (this.serialTests.length) {
      const serialWorkers = createWorkerObjects([this.serialTests], this.codecept.config, testRoot, workerOptions, config.selectedRuns)
      for (const worker of serialWorkers) {
        worker.workerIndex = this.workers.length
        worker.serial = true
        this.workers.push(worker)
      }
    }

    this.numberOfWorkers = this.workers.length
  }

  /**
   * Splits tests into groups according to `config.by`:
   * - `suite`
   * - `test`
   * - `pool`
   * - `function(numberOfWorkers)`
   *
   * This method can be overridden for custom distribution strategies.
   */
  async splitTestsByGroups(numberOfWorkers, config) {
    if (isFunction(config.by)) {
      const testGroups = config.by(numberOfWorkers)
      if (!Array.isArray(testGroups)) {
        throw new Error('Test group should be an array')
      }
      for (const testGroup of testGroups) {
        this.testGroups.push(await convertFilesToTestUids(testGroup))
      }
    } else if (typeof numberOfWorkers === 'number' && numberOfWorkers > 0) {
      if (config.by === 'pool') {
        this.createTestPool(numberOfWorkers)
      } else {
        const groups = config.by === 'suite' ? await this.createGroupsOfSuites(numberOfWorkers) : await this.createGroupsOfTests(numberOfWorkers)
        this.testGroups = withoutEmptyGroups(groups)
      }
    }
  }

  /**
   * Creates and registers a new worker manually.
   * Any config overrides previously queued via `overrideConfig()` are applied to the new worker.
   *
   * @returns {WorkerObject}
   */
  spawn() {
    const worker = new WorkerObject(this.numberOfWorkers)
    for (const override of this._pendingConfigOverrides || []) {
      worker.addConfig(override)
    }
    this.workers.push(worker)
    this.numberOfWorkers += 1
    return worker
  }

  /**
   * @param {number} numberOfWorkers
   */
  async createGroupsOfTests(numberOfWorkers) {
    if (!this.codecept) return createEmptyGroups(numberOfWorkers)

    return withLoadedMocha(this.codecept.testFiles, this.codecept.config.mocha, this.options, mocha => distributeTestsRoundRobin(mocha, numberOfWorkers), {
      codecept: this.codecept,
    })
  }

  /**
   * @param {number} numberOfWorkers
   */
  async createGroupsOfSuites(numberOfWorkers) {
    if (!this.codecept) return createEmptyGroups(numberOfWorkers)

    return withLoadedMocha(this.codecept.testFiles, this.codecept.config.mocha, this.options, mocha => distributeSuitesGreedy(mocha, numberOfWorkers), {
      codecept: this.codecept,
    })
  }

  /**
   * Collects tests matching `--serial` option or `serial` config pattern.
   * These tests are excluded from parallel workers and run one by one after them.
   *
   * @returns {Promise<string[]>}
   */
  async createGroupOfSerialTests() {
    const pattern = this.options.serial || this.codecept?.config.serial
    if (!pattern) return []

    return withLoadedMocha(this.codecept.testFiles, this.codecept.config.mocha, this.options, mocha => collectSerialTestUids(mocha, pattern), {
      codecept: this.codecept,
      reload: true,
    })
  }

  /**
   * @param {number} numberOfWorkers
   */
  createTestPool(numberOfWorkers) {
    this.testPool = []
    this.testPoolInitialized = false
    this.testGroups = createEmptyGroups(numberOfWorkers)
  }

  /**
   * Lazily populates the test file pool on first request.
   */
  _initializeTestPool() {
    if (this.testPoolInitialized) return

    if (!this.codecept) {
      output.log('Warning: codecept not initialized when initializing test pool')
      this.testPoolInitialized = true
      return
    }

    const files = this.codecept.testFiles
    if (files?.length) {
      // Distribute test files rather than UIDs because ESM UIDs are not stable across mocha instances
      this.testPool.push(...files)
    }

    this.testPoolInitialized = true
  }

  /**
   * Gets the next test file from the pool.
   * @returns {string|undefined}
   */
  getNextTest() {
    if (!this.testPoolInitialized) {
      this._initializeTestPool()
    }
    return this.testPool.shift()
  }

  /**
   * Merges config overrides into all existing workers and queues them for parent initialization
   * and any workers created later (auto-initialized or manually spawned).
   * @param {object} config
   */
  overrideConfig(config) {
    if (!config || typeof config !== 'object' || Object.keys(config).length === 0) return

    this._pendingConfigOverrides = this._pendingConfigOverrides || []
    this._pendingConfigOverrides.push(config)

    for (const worker of this.workers) {
      if (worker.runOutputDir && config.output !== undefined) {
        const runFolderName = path.basename(worker.runOutputDir)
        const scopedOutput = `${config.output}${path.sep}${runFolderName}`
        worker.addConfig({ ...config, output: scopedOutput })
        worker.runOutputDir = path.resolve(worker.testRoot, scopedOutput)
        mkdirp.sync(worker.runOutputDir)
      } else {
        worker.addConfig(config)
      }
    }
  }

  async bootstrapAll() {
    await this._ensureInitialized()
    await WebServer.startAll(this.codecept.config.webServer)
    return runHook(this.codecept.config.bootstrapAll, 'bootstrapAll')
  }

  async teardownAll() {
    await this._ensureInitialized()
    try {
      return await runHook(this.codecept.config.teardownAll, 'teardownAll')
    } finally {
      await WebServer.stopAll()
    }
  }

  async run() {
    await this._ensureInitialized()
    recorder.startUnlessRunning()
    event.dispatcher.emit(event.workers.before)
    store.workerMode = true
    process.env.RUNS_WITH_WORKERS = 'true'

    // Attach completion promise before launching threads so fast-exiting workers can never race past 'end'
    const runFinished = new Promise(resolve => this.once('end', resolve))

    if (this.workers.length === 0) {
      if (process.env.CI && !process.env.DONT_FAIL_ON_EMPTY_RUN) {
        output.print()
        output.error('No tests were executed. Failing on CI to avoid false positives')
        output.error('To disable this check, set `DONT_FAIL_ON_EMPTY_RUN` environment variable to true in CI config')
        this.errors.push(new Error('No tests were executed. Failing on CI to avoid false positives'))
      }
      this._finishRun()
      return runFinished
    }

    const effectiveDelay = computeStaggerDelay(this.codecept?.config, this.workers.length)
    let launchedParallel = 0

    for (const worker of this.workers) {
      if (worker.serial) continue
      // Delay only between launches; never wait after the last launch
      if (launchedParallel > 0 && effectiveDelay > 0) {
        await new Promise(resolve => setTimeout(resolve, effectiveDelay))
      }
      const workerThread = spawnWorkerThread(worker, {
        isPoolMode: Boolean(this.isPoolMode),
        skipTests: this.serialTests || [],
      })
      this._listenWorkerEvents(workerThread)
      launchedParallel += 1
    }

    if (launchedParallel === 0) {
      this._runSerialWorker()
    }

    recorder.add('workers started', () => {
      // Workers are already running; placeholder keeps recorder queue consistent
    })

    return runFinished
  }

  _runSerialWorker() {
    const parallelWorkers = this.workers.filter(worker => !worker.serial)
    if (this.closedWorkers < parallelWorkers.length) return

    const worker = this.workers[this.closedWorkers]
    if (!worker) return

    this._listenWorkerEvents(spawnWorkerThread(worker))
  }

  /**
   * @returns {Array<WorkerObject>}
   */
  getWorkers() {
    return this.workers
  }

  /**
   * @returns {boolean}
   */
  isFailed() {
    return (Container.result().failures.length || this.errors.length) > 0
  }

  _listenWorkerEvents(worker) {
    if (this.isPoolMode) {
      this.activeWorkers?.set(worker, { available: true, workerIndex: null })
    }

    let currentTest = null
    let autoTerminated = false
    let cancelAutoExit = null

    const watchdog = createWorkerWatchdog(worker, {
      getCurrentTest: () => currentTest,
    })

    worker.on('message', message => {
      watchdog.touch()

      if (worker.runOutputDir) {
        tagWithRun(message, worker.runOutputDir)
      }

      if (message.event === event.test.started && message.data) {
        currentTest = message.data.title || message.data.fullTitle
      }

      output.process(message.workerIndex)

      if (message.type === 'REQUEST_TEST') {
        if (this.isPoolMode) {
          const nextTest = this.getNextTest()
          worker.postMessage(nextTest ? { type: 'TEST_ASSIGNED', test: nextTest } : { type: 'NO_MORE_TESTS' })
        }
        return
      }

      if (!message.event) {
        return this.emit('message', message)
      }

      if (!this._testStates) {
        this._testStates = new TestStateTracker()
      }

      routeWorkerEvent(message, {
        emitter: this,
        testStates: this._testStates,
        onAllResult: () => {
          cancelAutoExit?.()
          cancelAutoExit = scheduleAutoExit(worker, () => {
            autoTerminated = true
          })
        },
      })
    })

    worker.on('error', err => {
      console.error('[Main] Worker error:', err.message || err)
      output.error(`Worker Error: ${err.stack}`)
      if (currentTest) {
        console.error(`[Main] Failed during test: ${currentTest}`)
      }
      this.errors.push(err)
    })

    worker.on('exit', code => {
      watchdog.stop()
      cancelAutoExit?.()
      this.activeWorkers?.delete(worker)
      this.closedWorkers += 1

      if (code !== 0 && !autoTerminated) {
        console.error(`[Main] Worker exited with code ${code}`)
        if (currentTest) {
          console.error(`[Main] Last test running: ${currentTest}`)
        }
        this.errors.push(new Error(`Worker exited with code ${code}${currentTest ? ` while running "${currentTest}"` : ''}`))
        process.exitCode = 1
      }

      if (this.closedWorkers === this.numberOfWorkers) {
        this._finishRun()
      } else {
        this._runSerialWorker()
      }
    })
  }

  _finishRun() {
    event.dispatcher.emit(event.workers.after, { tests: this.workers.map(worker => worker.tests) })

    const result = Container.result()
    this._testStates?.flush(this, result)

    const hasFailedTests = result.hasFailed || result.tests.some(test => test.state === 'failed')
    process.exitCode = hasFailedTests || this.errors.length > 0 ? 1 : 0

    this.emit(event.all.result, result)
    event.dispatcher.emit(event.workers.result, result)
    if (result.tests.length) result.save()
    this.emit('end')
  }

  printResults() {
    const result = Container.result()
    result.finish()

    // Reset process prefix for main thread summary output
    output.process(null)
    output.print()

    this.failuresLog = result.failures.filter(log => log.length && typeof log[1] === 'number').map(([format, , title, message, stack], i) => [format, i + 1, title, message, stack])

    if (this.failuresLog.length) {
      output.print()
      output.print('-- FAILURES:')
      this.failuresLog.forEach(log => output.print(...log))
    }

    output.result(result.stats?.passes || 0, result.stats?.failures || 0, result.stats?.pending || 0, ms(result.duration), result.stats?.failedHooks || 0)

    process.env.RUNS_WITH_WORKERS = 'false'
  }
}

export default Workers
