import path from 'path'
import Container from '../container.js'
import event from '../event.js'
import output from '../output.js'
import { deserializeTest } from '../mocha/test.js'
import { deserializeSuite } from '../mocha/suite.js'
import deserializeStep from '../step/deserialize.js'

const identity = data => data

/**
 * Events forwarded verbatim (after deserialization) to both the Workers emitter and global event.dispatcher.
 */
const FORWARDED_EVENT_DESERIALIZERS = {
  [event.suite.before]: deserializeSuite,
  [event.suite.after]: deserializeSuite,
  [event.test.before]: deserializeTest,
  [event.test.started]: deserializeTest,
  [event.test.skipped]: deserializeTest,
  [event.test.after]: deserializeTest,
  [event.step.started]: deserializeStep,
  [event.step.passed]: deserializeStep,
  [event.step.finished]: deserializeStep,
  [event.hook.failed]: identity,
  [event.hook.passed]: identity,
  [event.hook.finished]: identity,
}

/**
 * Tags worker event payloads with the multi-run output directory and run-scoped test UID
 * so parallel browser runs do not collide in main-process results or reports.
 */
export function tagWithRun(message, runOutputDir) {
  if (!message?.event || !message.data || typeof message.data !== 'object') return

  const runName = path.basename(runOutputDir)
  const tag = obj => {
    if (!obj || typeof obj !== 'object' || obj.outputDir) return
    obj.outputDir = runOutputDir
    if (obj.uid) obj.uid = `${obj.uid}@${runName}`
  }

  tag(message.data)
  if (Array.isArray(message.data.tests)) {
    message.data.tests.forEach(tag)
  }
}

/**
 * Tracks per-test completion states across retries so main-process listeners receive
 * intermediate retry failures + final pass, or only the final state for non-retry runs.
 */
export class TestStateTracker {
  constructor() {
    this._states = new Map()
  }

  record(uid, data, workerIndex) {
    const isFailed = Boolean(data?.err) || data?.state === 'failed'
    let entry = this._states.get(uid)
    if (!entry) {
      entry = { states: [], lastData: data, workerIndex }
      this._states.set(uid, entry)
    }
    entry.states.push({ isFailed, data })
    entry.lastData = data
  }

  flush(emitter, result) {
    for (const { states, workerIndex } of this._states.values()) {
      output.process(workerIndex)

      const lastState = states[states.length - 1]
      result.addTest(deserializeTest(lastState.data))

      // Retry pattern: at least one failure followed later by a passing attempt
      const hasRetryPattern = states.length > 1 && states.some((state, index) => state.isFailed && index < states.length - 1 && !states[index + 1].isFailed)

      if (hasRetryPattern) {
        for (const state of states) {
          emitter.emit(state.isFailed ? event.test.failed : event.test.passed, deserializeTest(state.data))
        }
      } else {
        emitter.emit(lastState.isFailed ? event.test.failed : event.test.passed, deserializeTest(lastState.data))
      }
    }

    this._states.clear()
  }

  clear() {
    this._states.clear()
  }
}

/**
 * Routes a single lifecycle/test/step/hook event message from a worker thread to main-process emitters and Result.
 */
export function routeWorkerEvent(message, { emitter, testStates, onAllResult }) {
  const { event: eventName, data, workerIndex } = message

  if (eventName === event.all.result) {
    const result = Container.result()
    if (data?.stats) result.addStats(data.stats)
    if (data?.failures) result.addFailures(data.failures)
    if (data?.tests) {
      for (const test of data.tests) {
        result.addTest(deserializeTest(test))
      }
    }
    onAllResult?.()
    return
  }

  if (eventName === event.test.failed) {
    // Hook failures do not produce a test.finished event, so emit them immediately.
    // Regular test failures are emitted from test.finished to handle retries cleanly.
    if (data?.hookName) {
      emitter.emit(event.test.failed, deserializeTest(data))
    }
    return
  }

  if (eventName === event.test.passed) {
    // Deferred until test.finished / flush so retried tests report consistent events
    return
  }

  if (eventName === event.test.finished) {
    const uid = data?.uid
    if (uid && testStates) {
      testStates.record(uid, data, workerIndex)
    } else {
      const isFailed = Boolean(data?.err) || data?.state === 'failed'
      emitter.emit(isFailed ? event.test.failed : event.test.passed, deserializeTest(data))
    }

    const test = deserializeTest(data)
    emitter.emit(event.test.finished, test)
    event.dispatcher.emit(event.test.finished, test)
    return
  }

  if (eventName === event.step.failed) {
    const step = deserializeStep(data)
    emitter.emit(event.step.failed, step, step.error)
    event.dispatcher.emit(event.step.failed, step, step.error)
    return
  }

  const deserialize = FORWARDED_EVENT_DESERIALIZERS[eventName]
  if (deserialize) {
    const payload = deserialize(data)
    emitter.emit(eventName, payload)
    event.dispatcher.emit(eventName, payload)
  }
}
