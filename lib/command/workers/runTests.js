import tty from 'tty'
import { parentPort, workerData } from 'worker_threads'

if (!tty.getWindowSize) {
  // Mocha reporters fall back to this legacy API when process.stdout.getWindowSize is unavailable
  tty.getWindowSize = () => [40, 80]
}

const { options, tests, skipTests = [], exampleUids, testRoot, workerIndex, poolMode } = workerData

const POOL_PROTOCOL_TYPES = new Set(['TEST_ASSIGNED', 'NO_MORE_TESTS'])
const POOL_ALLOW_MARKERS = ['[Worker', '✔', '✖', 'Scenario Steps:', '◯ Scenario Steps:', '-- FAILURES:', 'AssertionError:', 'Feature(']
const POOL_SUPPRESS_MARKERS = ['  FAIL  |', '  OK  |', '◯ File:']
const VERBOSE_STDOUT_SUPPRESS_MARKERS = ['  FAIL  |', '  OK  |', '-- FAILURES:', 'AssertionError:', '◯ File:', '◯ Scenario Steps:']
const VERBOSE_CONSOLE_SUPPRESS_MARKERS = ['  FAIL  |', '  OK  |', '-- FAILURES:']

// Loaded dynamically inside main() to avoid ES Module loader race conditions in Node 22.x worker threads
let deps = null

function containsAny(text, markers) {
  return typeof text === 'string' && markers.some(marker => text.includes(marker))
}

function logWorkerError(label, err) {
  if (err && typeof err === 'object' && err.stack && deps?.container?.tsFileMapping && deps?.fixErrorStack) {
    const fileMapping = deps.container.tsFileMapping()
    if (fileMapping) {
      deps.fixErrorStack(err, fileMapping)
    }
  }

  const message = err?.message || String(err)
  process.stderr.write(`[Worker ${workerIndex}] ${label}: ${message}\n`)
  if (err?.stack) {
    process.stderr.write(`${err.stack}\n`)
  }
}

function installGlobalErrorHandlers() {
  process.on('uncaughtException', err => {
    logWorkerError('UNCAUGHT EXCEPTION', err)

    // Let Mocha handle assertion errors instead of killing the worker
    if (err.name === 'AssertionError' || err.message?.includes('expected')) {
      return
    }
    process.exit(1)
  })

  process.on('unhandledRejection', reason => {
    logWorkerError('UNHANDLED REJECTION', reason)
    // Do not exit — killing the worker silently drops every remaining test from the report.
  })
}

/**
 * Configures worker stdout/console filtering so the main process owns the aggregated summary
 * without leaking suppressed worker output into memory.
 */
function configureWorkerOutput() {
  const originalWrite = process.stdout.write.bind(process.stdout)

  if (poolMode && !options.debug) {
    process.stdout.write = chunk => {
      if (containsAny(chunk, POOL_ALLOW_MARKERS)) return originalWrite(chunk)
      if (containsAny(chunk, POOL_SUPPRESS_MARKERS)) return true
      return originalWrite(chunk)
    }
    return
  }

  if (!poolMode && !options.debug && !options.verbose) {
    process.stdout.write = chunk => {
      if (typeof chunk === 'string' && chunk.includes('[Worker')) {
        return originalWrite(chunk)
      }
      return true
    }
    return
  }

  // Verbose/debug mode: allow step output but suppress per-worker summary duplicates
  const originalConsoleLog = console.log.bind(console)

  process.stdout.write = chunk => {
    if (containsAny(chunk, VERBOSE_STDOUT_SUPPRESS_MARKERS)) return true
    return originalWrite(chunk)
  }

  console.log = (...args) => {
    if (containsAny(args.join(' '), VERBOSE_CONSOLE_SUPPRESS_MARKERS)) return
    return originalConsoleLog(...args)
  }
}

async function loadWorkerModules() {
  // Keep sequential dynamic imports to avoid Node 22.x worker-thread ESM loader races
  const eventModule = await import('../../event.js')
  const containerModule = await import('../../container.js')
  const utilsModule = await import('../utils.js')
  const coreUtilsModule = await import('../../utils.js')
  const codeceptModule = await import('../../codecept.js')
  const typescriptModule = await import('../../utils/typescript.js')
  const loadTestsModule = await import('../../mocha/loadTests.js')

  return {
    event: eventModule.default,
    container: containerModule.default,
    getConfig: utilsModule.getConfig,
    tryOrDefault: coreUtilsModule.tryOrDefault,
    deepMerge: coreUtilsModule.deepMerge,
    Codecept: codeceptModule.default,
    fixErrorStack: typescriptModule.fixErrorStack,
    loadTests: loadTestsModule.default,
  }
}

function serializeError(err) {
  if (!err) return null
  try {
    return {
      message: err.message,
      stack: err.stack,
      name: err.name,
      actual: err.actual,
      expected: err.expected,
    }
  } catch {
    return { message: 'Error could not be serialized', name: 'Error' }
  }
}

function postToParent(payload) {
  parentPort?.postMessage(payload)
}

function safelyPostToParent(payload) {
  try {
    postToParent(payload)
  } catch {
    const fallback = { ...payload }
    if (fallback.data?.err) {
      fallback.data = { ...fallback.data, err: serializeError(fallback.data.err) }
    }

    try {
      postToParent(fallback)
    } catch {
      postToParent({
        event: payload.event,
        workerIndex,
        data: {
          title: fallback.data?.title || 'Unknown',
          state: fallback.data?.state || 'error',
          err: { message: 'Data could not be serialized' },
        },
      })
    }
  }
}

/**
 * Recursively filters tests across nested Mocha suites.
 */
function filterSuites(suites, keep) {
  for (const suite of suites) {
    suite.tests = suite.tests.filter(keep)
    filterSuites(suite.suites, keep)
  }
}

/**
 * Listens for non-pool parent messages (e.g. WorkerStorage.share support payloads) in both modes
 * without interfering with pool-mode TEST_ASSIGNED / NO_MORE_TESTS requests.
 */
function attachParentMessageListener(container) {
  parentPort?.on('message', message => {
    if (!message || POOL_PROTOCOL_TYPES.has(message.type)) return
    if (message.data && typeof message.data === 'object') {
      container.share(message.data, { local: true })
    }
  })
}

function initializeListeners(event, container) {
  const { dispatcher } = event

  const forwardSimplified = [
    event.suite.before,
    event.suite.after,
    event.test.before,
    event.test.after,
    event.test.skipped,
    event.step.started,
    event.step.passed,
    event.step.failed,
    event.step.finished,
    event.hook.passed,
    event.hook.finished,
  ]

  for (const eventName of forwardSimplified) {
    dispatcher.on(eventName, item => {
      safelyPostToParent({ event: eventName, workerIndex, data: item.simplify() })
    })
  }

  dispatcher.on(event.test.started, test => {
    test.start = new Date()
    safelyPostToParent({ event: event.test.started, workerIndex, data: test.simplify() })
  })

  dispatcher.on(event.test.finished, (test, err) => {
    safelyPostToParent({
      event: event.test.finished,
      workerIndex,
      data: { ...test.simplify(), err: serializeError(err) },
    })
  })

  dispatcher.on(event.test.failed, (test, err, hookName) => {
    safelyPostToParent({
      event: event.test.failed,
      workerIndex,
      data: { ...test.simplify(), err: serializeError(err), hookName },
    })
  })

  dispatcher.on(event.test.passed, (test, err) => {
    safelyPostToParent({
      event: event.test.passed,
      workerIndex,
      data: { ...test.simplify(), err: serializeError(err) },
    })
  })

  dispatcher.on(event.hook.failed, (hook, err) => {
    safelyPostToParent({
      event: event.hook.failed,
      workerIndex,
      data: { ...hook.simplify(), err: serializeError(err) },
    })
  })

  if (!poolMode) {
    dispatcher.once(event.all.after, () => {
      postToParent({ event: event.all.after, workerIndex, data: container.result().simplify() })
    })

    dispatcher.once(event.all.result, () => {
      postToParent({ event: event.all.result, workerIndex, data: container.result().simplify() })
      parentPort?.close()
    })
  }
}

function disablePause() {
  global.pause = () => {}
}

async function bootstrapWorker(codecept) {
  try {
    await codecept.bootstrap()
  } catch (err) {
    throw new Error(`Error while running bootstrap file :${err}`)
  }
}

/**
 * Requests the next test file from the main-thread pool coordinator.
 * Ignores unrelated parent messages (e.g. share broadcasts) so requests can never deadlock.
 *
 * @returns {Promise<string|null>} Test file path or null when pool is exhausted.
 */
function requestNextPoolTest() {
  return new Promise(resolve => {
    const onMessage = message => {
      if (!message || !POOL_PROTOCOL_TYPES.has(message.type)) return
      parentPort?.off('message', onMessage)
      resolve(message.type === 'TEST_ASSIGNED' ? message.test : null)
    }

    // Attach listener before requesting to eliminate any reply race
    parentPort?.on('message', onMessage)
    postToParent({ type: 'REQUEST_TEST', workerIndex })
  })
}

async function runPoolTestFile(testFile, codecept, skipTestSet, { container, loadTests }) {
  container.createMocha()
  const mocha = container.mocha()
  mocha.files = [testFile]

  await loadTests(mocha, { exampleUids })
  codecept.filterLastFailedTests(mocha)
  if (skipTestSet.size > 0) {
    filterSuites(mocha.suite.suites, test => !skipTestSet.has(test.uid))
  }

  if (mocha.suite.total() === 0) return

  // Run only this file's Mocha suite rather than codecept.run() (which resets mocha.files to all files)
  await new Promise(resolve => mocha.run(() => resolve()))

  // Yield a turn so async Mocha CLI reporter 'end' handlers finish updating container.result()
  await new Promise(resolve => setImmediate(resolve))
}

async function runPoolTests(codecept, { event, container, loadTests }) {
  await bootstrapWorker(codecept)
  attachParentMessageListener(container)
  initializeListeners(event, container)
  disablePause()

  event.dispatcher.emit(event.all.before, codecept)

  const skipTestSet = new Set(skipTests)
  while (true) {
    const testFile = await requestNextPoolTest()
    if (!testFile) break
    await runPoolTestFile(testFile, codecept, skipTestSet, { container, loadTests })
  }

  event.dispatcher.emit(event.all.after, codecept)

  try {
    await codecept.teardown()
  } catch (err) {
    console.error('Teardown error:', err)
  }

  const result = container.result()
  const stats = result.stats || {}
  const consolidatedStats = {
    passes: stats.passes || 0,
    failures: stats.failures || 0,
    tests: stats.tests || 0,
    pending: stats.pending || 0,
    failedHooks: stats.failedHooks || 0,
  }

  const finalResult = {
    hasFailed: consolidatedStats.failures > 0,
    stats: consolidatedStats,
    duration: 0,
    tests: [],
    failures: result.failures || [],
  }

  postToParent({ event: event.all.after, workerIndex, data: finalResult })
  postToParent({ event: event.all.result, workerIndex, data: finalResult })

  // Allow queued IPC messages to flush before closing the worker port
  await new Promise(resolve => setTimeout(resolve, 100))
  parentPort?.close()
}

async function runAssignedTests(codecept, { event, container }) {
  await bootstrapWorker(codecept)
  attachParentMessageListener(container)
  initializeListeners(event, container)
  disablePause()

  try {
    await codecept.run()
  } finally {
    try {
      await codecept.teardown()
    } catch {
      // Ignore teardown errors so original test/run errors are preserved
    }
  }
}

async function initCodecept({ getConfig, tryOrDefault, deepMerge, Codecept }) {
  const overrideConfigs = tryOrDefault(() => JSON.parse(options.override), {})

  let baseConfig
  try {
    baseConfig = await getConfig(options.config || testRoot)
  } catch (configErr) {
    logWorkerError('FAILED loading config', configErr)
    await new Promise(resolve => setTimeout(resolve, 100))
    process.exit(1)
  }

  // Deep merge keeps dynamic config entries (e.g. functions) intact
  const config = deepMerge(baseConfig, overrideConfigs)
  const codecept = new Codecept(config, { ...options, child: workerIndex })

  try {
    await codecept.init(testRoot)
  } catch (initErr) {
    logWorkerError('FAILED during codecept.init()', initErr)
    process.exit(1)
  }

  codecept.loadTests()
  return codecept
}

async function main() {
  installGlobalErrorHandlers()
  configureWorkerOutput()

  try {
    deps = await loadWorkerModules()
    const codecept = await initCodecept(deps)

    if (poolMode) {
      await runPoolTests(codecept, deps)
      return
    }

    const mocha = deps.container.mocha()
    mocha.files = codecept.testFiles
    await deps.loadTests(mocha, { exampleUids })

    const assignedTestSet = new Set(tests)
    filterSuites(mocha.suite.suites, test => assignedTestSet.has(test.uid))

    if (mocha.suite.total() > 0) {
      await runAssignedTests(codecept, deps)
    } else {
      console.error(`[Worker ${workerIndex}] ERROR: No tests found after filtering! Assigned ${tests.length} UIDs but none matched.`)
      parentPort?.close()
    }
  } catch (err) {
    logWorkerError('FATAL ERROR', err)
    process.exit(1)
  }
}

main()
