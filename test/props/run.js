import assert from 'node:assert/strict'
import { clearTimeout, setTimeout } from 'node:timers'
import { setImmediate as turn } from 'node:timers/promises'
import * as fc from 'fast-check'
import sinon from 'sinon'
import recorder from '../../lib/recorder.js'
import * as queue from './recorder.js'
import * as lifecycle from './lifecycle.js'
import * as pool from './workers.js'
import * as shell from './pause.js'
import * as effects from './effects.js'
import * as steps from './steps.js'
import * as interruption from './interruption.js'
import * as data from './data.js'
import * as retryModels from './retries.js'
import * as timeouts from './timeouts.js'
import * as gherkin from './gherkin.js'
import * as assertions from './assertions.js'
import * as locator from './locator.js'
import * as healing from './heal.js'

// Run serially in a dedicated process so Mocha can't consume rejection events.
const { PBT_SEED, PBT_PATH, PBT_RUNS = '100' } = process.env
const options = { numRuns: Number(PBT_RUNS) }
assert(Number.isSafeInteger(options.numRuns) && options.numRuns > 0)
if (PBT_SEED) options.seed = Number(PBT_SEED)
if (PBT_PATH) options.path = PBT_PATH

async function checked(run) {
  const leaks = []
  const record = reason => leaks.push(reason)
  process.on('unhandledRejection', record)
  process.on('rejectionHandled', record)
  recorder.start()
  const deadline = Promise.withResolvers()
  const timer = setTimeout(() => deadline.reject(new Error('Core operation did not finish')), 2000)
  try {
    await Promise.race([run(), deadline.promise])
    await turn()
    await turn()
    assert.deepEqual(leaks, [])
  } finally {
    clearTimeout(timer)
    sinon.restore()
    recorder.stop()
    recorder.retries = []
    process.off('unhandledRejection', record)
    process.off('rejectionHandled', record)
  }
}

// Always replay the minimized failures, including in short smoke runs.
const fastWorker = { delay: 0, crash: false, messages: 0 }
const plainTest = { steps: [], mode: 'sync', failure: 'none', position: 0, teardownFails: false }
const examples = {
  listenerTasks: [
    [{ test: plainTest, terminal: false, started: ['throw'], passed: [], failed: [] }],
    [{ test: { ...plainTest, failure: 'step' }, terminal: false, started: ['throw'], passed: [], failed: [] }],
  ],
  sessions: [[['a', 'nest', 'restore', 'reset']]],
  timeoutLifecycle: [[{ spent: 1, left: 2, limit: 0, disabled: false, offset: 0, action: 'resolve', retry: false, lateReject: true }]],
  outlineExecution: [[['<role>', '$&', '東京']]],
  stepLoading: [[['Given', 'fail', 'clear', 'When']]],
  bddPause: [[{ reject: true, failAfter: false }], [{ reject: false, failAfter: true }]],
  pageScopes: [[{ depth: 2, failure: 'step', outer: true }]],
  sessionLifecycle: [[{ names: ['constructor', '__proto__', 'constructor'], failure: 'stop' }]],
  assertionReuse: [[{ a: '', b: '', same: true, list: [], v: null }]],
  locatorChain: [[{ items: ["a'b"], commands: [{ name: 'withClass', value: "a'b" }] }]],
  timeoutPrecedence: [[{ values: { stepTimeoutHard: 100, codeLimitTime: 500, stepTimeoutSoft: 900 }, order: ['stepTimeoutHard', 'codeLimitTime', 'stepTimeoutSoft'] }]],
  retryBudget: [[{ budget: 5, perAttempt: 2, delay: 1, retries: 1 }], [{ budget: 6, perAttempt: 4, delay: 5, retries: 2 }]],
  retryLifecycle: [[{ limit: 2, actions: [{ name: 'advance', value: 13 }, { name: 'release', value: true }, { name: 'reject' }, { name: 'reset' }] }]],
  dataIdentity: [[{ mode: 'all', rows: [{ data: {}, skip: false }, { data: { role: undefined }, skip: false }] }]],
  maskedExamples: [[['admin', 'guest']]],
  outlineIdentity: [[['sam', 'sam']]],
  exampleFiles: [[{ name: '界'.repeat(100), hook: true, unique: true }]],
  lateInjection: [
    [{ reset: false, retry: false, step: false, forced: false }],
    [{ reset: true, retry: false, step: true, forced: false }],
    [{ reset: false, retry: true, step: false, forced: true }],
  ],
  dynamicQueue: [[{ depth: 2, fail: false, delayed: false }]],
  scopes: [
    [{ stack: ['a', 'within', 'a'], failure: 'queued' }],
    [{ stack: ['within', 'within'], failure: 'reject' }],
  ],
  afterCleanup: [[{ hook: false, fail: true, delayed: true, count: 1 }], [{ hook: true, fail: false, delayed: true, count: 2 }]],
  retryBoundary: [[{ resetDuringRetry: true, retries: 1 }]],
  subscriptions: [[[{ name: 'hook.failed', emits: 0, once: true }]]],
  hookBoundary: [[{ failed: true, steps: 0 }]],
  listenerErrors: [[{ once: true, late: true, count: 2 }]],
  stepTrace: [[['sync', 'sync']], [['throw', 'sync']]],
  lateStep: [
    [{ reject: false, queued: 1, catchErrors: false }],
    [{ reject: true, queued: 0, catchErrors: true }],
  ],
  workers: [[{ parallel: [fastWorker, fastWorker], serial: [], stagger: 1 }]],
  effects: [
    [{ kind: 'awaited', fail: true, soft: false, nested: true, same: true, auto: true }],
    [{ kind: 'reject', fail: true, soft: true, nested: true, same: true, auto: true }],
    [{ kind: 'throw', fail: true, soft: false, nested: false, auto: true }],
    [{ kind: 'reject', fail: true, soft: true, nested: true, auto: true }],
  ],
  retryEffect: [[{ kind: 'throw', limit: 1, failures: 1 }]],
  pauseDriver: [
    [{ now: false, outcome: 'reject', earlyFinish: false }],
    [{ now: true, outcome: 'resolve', earlyFinish: true }],
  ],
  abandoned: [[{ restart: false, nested: false, reject: true }]],
  hooks: [[{ name: 'before', retries: 1, failures: 1, queued: true }]],
  healedScenarios: [
    [{ scenarios: [{ steps: [{ kind: 'throw', fixes: ['sync'] }, { kind: 'sync', fixes: [] }], mode: 'sync' }], healLimit: 1, retryRule: false }],
    [{ scenarios: [{ steps: [{ kind: 'reject', fixes: ['async'] }, { kind: 'sync', fixes: [] }], mode: 'await' }], healLimit: 1, retryRule: true }],
    [{ scenarios: [{ steps: [{ kind: 'reject', fixes: ['sync'] }, { kind: 'sync', fixes: [] }], mode: 'sync' }], healLimit: 1, retryRule: false }],
    [{ scenarios: [{ steps: [{ kind: 'reject', fixes: [] }, { kind: 'sync', fixes: ['sync'] }], mode: 'sync' }], healLimit: 1, retryRule: false }],
  ],
  healedScopes: [[{ stack: ['tryTo'], kind: 'throw', fix: 'sync', retryRule: false }], [{ stack: ['tryTo'], kind: 'throw', fix: 'throw', retryRule: false }]],
  healedHooks: [[{ name: 'before', steps: [{ kind: 'reject', fixes: ['sync'] }, { kind: 'sync', fixes: [] }], awaited: false, healLimit: 1, retryRule: false }]],
}

const properties = { ...queue, ...lifecycle, ...pool, ...shell, ...effects, ...steps, ...interruption, ...data, ...retryModels, ...timeouts, ...gherkin, ...assertions, ...locator, ...healing }
const selected = process.argv[2]
if (selected) assert(Object.hasOwn(properties, selected), 'Unknown property')
for (const [name, [inputs, run]] of Object.entries(properties)) {
  if (selected && selected !== name) continue
  console.log(name)
  await fc.assert(fc.asyncProperty(inputs, input => checked(() => run(input))), { ...options, examples: examples[name] ?? [] })
}
