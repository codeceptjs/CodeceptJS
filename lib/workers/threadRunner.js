import path, { dirname } from 'path'
import { fileURLToPath } from 'url'
import { Worker } from 'worker_threads'
import ms from 'ms'
import WorkerStorage from '../workerStorage.js'
import { serializeWorkerOptions } from './workerObject.js'
import { exampleUids } from './distributor.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)
const PATH_TO_WORKER = path.join(__dirname, '..', 'command', 'workers', 'runTests.js')

export const DEFAULT_WORKER_TIMEOUT = '5m'
export const DEFAULT_AUTO_EXIT_TIMEOUT_MS = 2000
export const DEFAULT_STAGGER_DELAY_MS = 200
export const DEFAULT_MAX_STAGGER_MS = 10000
const MAX_WATCHDOG_POLL_INTERVAL_MS = 30000
const MIN_WATCHDOG_POLL_INTERVAL_MS = 100

/**
 * Resolves a positive finite worker timeout in milliseconds, falling back to DEFAULT_WORKER_TIMEOUT
 * whenever an explicit or env-configured value is unparseable, non-finite, or non-positive.
 */
export function resolveWorkerTimeout(timeoutMs) {
  const defaultMs = ms(DEFAULT_WORKER_TIMEOUT)

  if (timeoutMs !== undefined) {
    return Number.isFinite(timeoutMs) && timeoutMs > 0 ? timeoutMs : defaultMs
  }

  const envValue = process.env.CODECEPT_WORKER_TIMEOUT
  if (!envValue) return defaultMs

  try {
    const parsed = ms(envValue)
    return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultMs
  } catch {
    return defaultMs
  }
}

/**
 * Computes effective stagger delay between worker launches, capped to keep total startup bounded.
 */
export function computeStaggerDelay(config = {}, workerCount = 1) {
  const configuredDelay = config.workerInitializationDelay !== undefined ? config.workerInitializationDelay : DEFAULT_STAGGER_DELAY_MS
  if (configuredDelay <= 0) return 0

  const maxStagger = config.workerInitializationMaxDelay ?? DEFAULT_MAX_STAGGER_MS
  return Math.min(configuredDelay, Math.floor(maxStagger / Math.max(1, workerCount - 1)))
}

/**
 * Spawns a worker_threads Worker, pipes stdout/stderr to the main process, and registers it in WorkerStorage.
 */
export function spawnWorkerThread(workerObject, { isPoolMode = false, skipTests = [] } = {}) {
  const worker = new Worker(PATH_TO_WORKER, {
    workerData: {
      options: serializeWorkerOptions(workerObject.options),
      tests: workerObject.tests,
      skipTests,
      exampleUids,
      testRoot: workerObject.testRoot,
      workerIndex: workerObject.workerIndex + 1,
      poolMode: isPoolMode,
    },
    stdout: true,
    stderr: true,
  })

  if (worker.stdout) {
    worker.stdout.setEncoding('utf8')
    worker.stdout.on('data', chunk => process.stdout.write(chunk))
  }

  if (worker.stderr) {
    worker.stderr.setEncoding('utf8')
    worker.stderr.on('data', chunk => process.stderr.write(chunk))
  }

  WorkerStorage.addWorker(worker)
  worker.runOutputDir = workerObject.runOutputDir
  return worker
}

/**
 * Monitors a worker thread for inactivity and terminates it if it hangs beyond the configured timeout.
 * Uses an adaptive poll interval so short timeouts (e.g. CODECEPT_WORKER_TIMEOUT=2s) trigger promptly.
 */
export function createWorkerWatchdog(worker, { timeoutMs, getCurrentTest } = {}) {
  const effectiveTimeout = resolveWorkerTimeout(timeoutMs)
  const pollInterval = Math.min(MAX_WATCHDOG_POLL_INTERVAL_MS, Math.max(MIN_WATCHDOG_POLL_INTERVAL_MS, Math.floor(effectiveTimeout / 2)))
  let lastActivity = Date.now()

  const intervalId = setInterval(() => {
    const elapsed = Date.now() - lastActivity
    if (elapsed > effectiveTimeout) {
      console.error(`[Main] Worker appears to be hanging (no activity for ${Math.floor(elapsed / 1000)}s). Terminating...`)
      const currentTest = getCurrentTest?.()
      if (currentTest) {
        console.error(`[Main] Last test: ${currentTest}`)
      }
      clearInterval(intervalId)
      worker.terminate()
    }
  }, pollInterval)

  return {
    touch() {
      lastActivity = Date.now()
    },
    stop() {
      clearInterval(intervalId)
    },
  }
}

/**
 * Schedules a fallback worker termination after `event.all.result` in case lingering handles keep the worker alive.
 * Returns a cancel function that must be called on worker exit so timers never leak.
 */
export function scheduleAutoExit(worker, onAutoTerminate) {
  const parsed = parseInt(process.env.CODECEPT_AUTO_EXIT_TIMEOUT, 10)
  if (parsed === 0) return () => {}

  const timeoutMs = Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_AUTO_EXIT_TIMEOUT_MS
  const timerId = setTimeout(() => {
    onAutoTerminate?.()
    worker.terminate()
  }, timeoutMs)

  return () => clearTimeout(timerId)
}
