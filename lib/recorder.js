import { AsyncLocalStorage } from 'node:async_hooks'
import debugModule from 'debug'
const debug = debugModule('codeceptjs:recorder')
import retrySchedule from 'retry'
import chalk from 'chalk'
import { printObjectProperties } from './utils.js'
import output from './output.js'
import { TimeoutError } from './timeout.js'
const MAX_TASKS = 100

// Async continuations retain the attempt that scheduled them, even after a
// timeout has already advanced the queue to a retry or a new test.
const attempts = new AsyncLocalStorage()
const retryWaits = new Set()

let promise
let running = false
let errFn
let queueId = 0
let sessionId = null
let sessionStack = [] // Stack to support nested sessions
let asyncErr = null
let ignoredErrs = []

let tasks = []
let oldPromises = []

const defaultRetryOptions = {
  retries: 0,
  minTimeout: 150,
  maxTimeout: 10000,
}

/**
 * Singleton object to record all test steps as promises and run them in chain.
 * @alias recorder
 * @interface
 */
const recorder = {
  /**
   * @type {Array<Object<string, *>>}
   * @inner
   */
  retries: [],

  /**
   * Start recording promises
   *
   * @api
   * @inner
   */
  start() {
    debug('Starting recording promises')
    running = true
    asyncErr = null
    errFn = null
    this.reset()
  },

  /**
   * @return {boolean}
   * @inner
   */
  isRunning() {
    return running
  },

  /**
   * @return {void}
   * @inner
   */
  startUnlessRunning() {
    if (!this.isRunning()) {
      this.start()
    }
  },

  /**
   * Add error handler to catch rejected promises
   *
   * @api
   * @param {function} fn
   * @inner
   */
  errHandler(fn) {
    errFn = fn
  },

  /**
   * Stops current promise chain, calls `catch`.
   * Resets recorder to initial state.
   *
   * @api
   * @inner
   */
  reset() {
    // A late rejection belongs to the discarded queue. Calling this.catch()
    // would invoke the next queue's error handler and stop recording.
    swallow(promise)
    oldPromises.forEach(swallow)
    queueId++
    for (const wake of retryWaits) wake()
    sessionId = null
    sessionStack = [] // Clear the session stack
    asyncErr = null
    output.log(`${currentQueue()} Starting recording promises`)
    promise = Promise.resolve()
    oldPromises = []
    tasks = []
    ignoredErrs = []
    this.session.running = false
    // reset this retries makes the retryFailedStep plugin won't work if there is Before/BeforeSuit block due to retries is undefined on Scenario
    // this.retries = [];
  },

  /**
   * @name CodeceptJS.recorder~session
   * @type {CodeceptJS.RecorderSession}
   * @inner
   */

  /**
   * @alias RecorderSession
   * @interface
   */
  session: {
    /**
     * @type {boolean}
     * @inner
     */
    running: false,

    /**
     * @param {string} name
     * @param {object} [options]
     * @param {boolean} [options.nested] Preserve an enclosing session even when its name matches.
     * @inner
     */
    start(name, { nested = false } = {}) {
      if (!nested && sessionId === name) {
        // re-starting the same session abandons the current (broken) chain
        // without polluting the session stack
        debug(`${currentQueue()}Session <${name}> already started, abandoning its chain`)
        tasks.push('--->')
        this.running = true
        swallow(promise)
        promise = Promise.resolve()
        return
      }
      if (sessionId) {
        debug(`${currentQueue()}Session already started as ${sessionId}, nesting session ${name}`)
        // Push current session to stack instead of restoring it
        sessionStack.push({
          id: sessionId,
          promise: promise,
          running: this.running,
        })
      }
      debug(`${currentQueue()}Starting <${name}> session`)
      tasks.push('--->')
      oldPromises.push(swallow(promise))
      this.running = true
      sessionId = name
      promise = Promise.resolve()
    },

    // Called inside a recorded task. Its parent queue already waits for this
    // wrapper, so restore the parent directly after draining the child.
    async run(name, body, cleanup) {
      const owner = queueId
      this.start(name, { nested: true })
      let result
      const failures = []
      try {
        result = await body()
      } catch (err) {
        failures.push(err)
      }
      try {
        if (owner === queueId) await recorder.drain()
      } catch (err) {
        failures.push(err)
      }
      try {
        await cleanup()
      } catch (err) {
        failures.push(err)
      } finally {
        if (owner === queueId) this.restore(name, { drained: true })
      }
      if (failures.length) throw failures[0]
      return result
    },

    /**
     * @param {string} [name]
     * @param {object} [options]
     * @inner
     */
    restore(name, { drained = false } = {}) {
      tasks.push('<---')
      debug(`${currentQueue()}Finalize <${name}> session`)
      this.running = false
      const restored = oldPromises.pop()
      if (drained) {
        promise = restored
      } else {
        this.catch(errFn)
        if (restored && restored !== promise) promise = promise.then(() => restored)
      }

      // Restore parent session from stack if available
      if (sessionStack.length > 0) {
        const parentSession = sessionStack.pop()
        sessionId = parentSession.id
        this.running = parentSession.running
        debug(`${currentQueue()}Restored parent session <${sessionId}>`)
      } else {
        sessionId = null
      }
    },

    /**
     * @param {function} fn
     * @inner
     */
    catch(fn) {
      promise = promise.catch(fn)
    },
  },

  /**
   * Adds a promise to a chain.
   * Promise description should be passed as first parameter.
   *
   * @param {string|function} taskName
   * @param {function} [fn]
   * @param {boolean} [force=false]
   * @param {boolean} [retry]
   *     undefined: `add(fn)` -> `false` and `add('step',fn)` -> `true`
   *     true: it will retries if `retryOpts` set.
   *     false: ignore `retryOpts` and won't retry.
   * @param {number|function} [timeout] in milliseconds, or a function returning it when the task starts
   * @return {Promise<*>}
   * @inner
   */
  add(taskName, fn = undefined, force = false, retry = undefined, timeout = undefined, getBudget = undefined) {
    if (this.isStale()) return Promise.resolve()
    const owner = queueId
    if (typeof taskName === 'function') {
      fn = taskName
      taskName = fn.toString()
      if (retry === undefined) retry = false
    }
    if (retry === undefined) retry = true
    if (!running && !force) {
      return Promise.resolve()
    }
    tasks.push(taskName)
    debug(chalk.gray(`${currentQueue()} Queued | ${taskName}`))

    return (promise = Promise.resolve(promise).then(res => {
      if (typeof timeout === 'function') timeout = timeout()
      debug(`${currentQueue()} Running | ${taskName} | Timeout: ${timeout || 'None'}`)

      const budget = getBudget?.()
      const expires = budget > 0 ? Date.now() + budget : Infinity
      const remaining = () => {
        const ms = expires - Date.now()
        if (ms <= 0) throw new TimeoutError(`Action ${taskName} exceeded the scenario timeout`)
        return ms
      }
      const runTask = () => runTimed(fn, { taskName, owner, input: res, limit: budget > 0 ? Math.min(timeout || Infinity, remaining()) : timeout })

      // no retries or unnamed tasks
      if (!this.retries.length || !taskName || !retry) return runTask()

      const retryRules = this.retries.slice().reverse()
      // prefer options for non-conditional retries, otherwise use the latest rule matching the error
      const findRetryOpts = err => retryRules.find(r => !r.when) || retryRules.find(r => r.when(err))

      return runTask().catch(async firstErr => {
        if (owner !== queueId) throw firstErr
        if (ignoredErrs.includes(firstErr)) return
        const rule = findRetryOpts(firstErr)
        if (!rule) throw firstErr
        const options = { ...defaultRetryOptions, ...rule }
        if (rule.beforeRetry || options.minTimeout === 0) options.minTimeout = options.maxTimeout = 0
        const delays = retrySchedule.timeouts(options)
        let failure = firstErr
        for (let i = 0; options.forever || i < delays.length; i++) {
          await waitForRetry(Math.min(delays[i % delays.length], remaining()), options.unref)
          if (owner !== queueId) throw firstErr
          const number = i + 2
          if (rule.beforeRetry) {
            await runTimed(() => rule.beforeRetry(number), { taskName, owner, limit: budget > 0 ? remaining() : undefined, cancelOnReset: true })
            if (owner !== queueId) throw firstErr
          }
          output.log(`${currentQueue()}Retrying... Attempt #${number}`)
          try {
            return await runTask()
          } catch (err) {
            if (owner !== queueId) throw err
            if (ignoredErrs.includes(err)) return
            if (!findRetryOpts(err)) throw err
            failure = err
          }
        }
        throw failure
      })
    }))
  },

  /**
   * @param {*} opts
   * @return {*}
   * @inner
   */
  retry(opts) {
    if (this.isStale() || !promise) return

    if (opts === null) {
      opts = {}
    }
    if (Number.isInteger(opts)) {
      opts = { retries: opts }
    }
    // Push retry options immediately so first step can see them
    this.retries.push(opts)
    return Promise.resolve()
  },

  /**
   * @param {function} [customErrFn]
   * @return {Promise<*>}
   * @inner
   */
  catch(customErrFn) {
    const owner = queueId
    const fnDescription = customErrFn
      ?.toString()
      ?.replace(/\s{2,}/g, ' ')
      .replace(/\n/g, ' ')
      ?.slice(0, 50)
    debug(chalk.gray(`${currentQueue()} Queued | catch with error handler ${fnDescription || ''}`))
    if (!promise) promise = Promise.resolve()
    return (promise = promise.catch(err => {
      output.log(`${currentQueue()}Error | ${err} ${fnDescription}...`)
      if (!(err instanceof Error)) {
        // strange things may happen
        err = new Error(`[Wrapped Error] ${printObjectProperties(err)}`) // we should be prepared for them
      }
      if (customErrFn) {
        customErrFn(err)
      } else if (owner === queueId && errFn) {
        errFn(err)
      }
      // A handler may itself start a new queue. Only stop the original.
      if (owner === queueId) this.stop()
    }))
  },

  /**
   * @param {function} customErrFn
   * @return {Promise<*>}
   * @inner
   */
  catchWithoutStop(customErrFn) {
    const fnDescription = customErrFn
      ?.toString()
      ?.replace(/\s{2,}/g, ' ')
      .replace(/\n/g, ' ')
      ?.slice(0, 50)
    if (!promise) promise = Promise.resolve()
    return (promise = promise.catch(err => {
      if (ignoredErrs.includes(err)) return // already caught

      // Handle terminal errors - don't continue, re-throw immediately
      if (err && (err.isTerminal || (err.message && (err.message.includes('ERR_ABORTED') || err.message.includes('frame was detached') || err.message.includes('Target page, context or browser has been closed'))))) {
        output.log(`${currentQueue()} Terminal Error | ${err} | ${fnDescription || ''}...`)
        throw err // Re-throw terminal errors immediately
      }

      output.log(`${currentQueue()} Error (Non-Terminated) | ${err} | ${fnDescription || ''}...`)
      if (!(err instanceof Error)) {
        // strange things may happen
        err = new Error(`[Wrapped Error] ${JSON.stringify(err)}`) // we should be prepared for them
      }
      if (customErrFn) {
        try {
          const result = customErrFn(err)
          // If customErrFn returns a value (not throwing), treat it as handled
          return result
        } catch (thrownErr) {
          // If customErrFn throws an error, propagate it up
          throw thrownErr
        }
      }
    }))
  },

  /**
   * Adds a promise which throws an error into a chain
   *
   * @api
   * @param {*} err
   * @inner
   */

  throw(err) {
    if (ignoredErrs.includes(err)) return promise // already caught
    // Replaying an already captured error can never make the step succeed.
    return this.add(
      `throw error: ${err.message}`,
      () => {
        if (ignoredErrs.includes(err)) return // already caught
        throw err
      },
      false,
      false,
    )
  },

  ignoreErr(err) {
    ignoredErrs.push(err)
  },

  /**
   * @param {*} err
   * @inner
   */
  saveFirstAsyncError(err) {
    if (asyncErr === null) {
      asyncErr = err
    }
  },

  /**
   * @return {*}
   * @inner
   */
  getAsyncErr() {
    return asyncErr
  },

  /**
   * @return {void}
   * @inner
   */
  cleanAsyncErr() {
    asyncErr = null
  },

  /**
   * Stops recording promises
   * @api
   * @inner
   */
  stop() {
    debug(this.toString())
    output.log(`${currentQueue()} Stopping recording promises`)
    running = false
  },

  /**
   * Get latest promise in chain.
   *
   * @api
   * @return {Promise<*>}
   * @inner
   */
  promise() {
    return promise
  },

  // Independent resource cleanup must still run after an earlier failure.
  // Preserve the original error if cleanup fails as well.
  addCleanup(fn) {
    if (this.isStale()) return
    promise = promise.then(fn, async err => {
      try {
        await fn()
      } catch (cleanupError) {
        output.error(cleanupError)
      }
      throw err
    })
  },

  isStale() {
    const attempt = attempts.getStore()
    return !!attempt && (attempt.expired || attempt.owner !== queueId)
  },

  // Mocha may synchronously start the next test from its completion callback.
  outsideTask(fn) {
    return attempts.exit(fn)
  },

  // A task can append more work while the previous tail is being awaited.
  async drain() {
    const owner = queueId
    let tail
    do {
      tail = promise
      await tail
    } while (owner === queueId && tail !== promise)
  },

  /**
   * Get a list of all chained tasks
   * @return {string}
   * @inner
   */
  scheduled() {
    return tasks.slice(-MAX_TASKS).join('\n')
  },

  /**
   * Get the queue id
   * @return {number}
   * @inner
   */
  getQueueId() {
    return queueId
  },

  /**
   * Get a state of current queue and tasks
   * @return {string}
   * @inner
   */
  toString() {
    return `Queue: ${currentQueue()}\n\nTasks: ${this.scheduled()}`
  },

  /**
   * Get current session ID
   * @return {string|null}
   * @inner
   */
  getCurrentSessionId() {
    return sessionId
  },
}

function runTimed(callback, { taskName, owner, limit, input, cancelOnReset }) {
  const attempt = { owner, expired: false }
  const deadline = Promise.withResolvers()
  const timer = setTimeout(() => {
    attempt.expired = true
    deadline.reject(new TimeoutError(`Action ${taskName} was interrupted on timeout ${limit}ms`))
  }, limit || 2e9)
  if (cancelOnReset) retryWaits.add(deadline.resolve)
  const work = attempts.run(attempt, () => Promise.resolve(input).then(callback))
  return Promise.race([deadline.promise, work]).finally(() => {
    clearTimeout(timer)
    if (cancelOnReset) retryWaits.delete(deadline.resolve)
  })
}

function waitForRetry(delay, unref) {
  return new Promise(resolve => {
    const wake = () => {
      clearTimeout(timer)
      retryWaits.delete(wake)
      resolve()
    }
    const timer = setTimeout(wake, delay)
    retryWaits.add(wake)
    if (unref) timer.unref?.()
  })
}

function swallow(p) {
  if (p) p.catch(() => {})
  return p
}

function currentQueue() {
  let session = ''
  if (sessionId) session = `<${sessionId}> `
  return `[${queueId}] ${session}`
}

export default recorder
