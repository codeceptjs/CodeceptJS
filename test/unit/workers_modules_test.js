import { EventEmitter } from 'events'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { expect } from 'chai'
import sinon from 'sinon'
import event from '../../lib/event.js'
import Container from '../../lib/container.js'
import Workers from '../../lib/workers.js'
import { collectSerialTestUids, createEmptyGroups, distributeSuitesGreedy, distributeTestsRoundRobin, excludeSerialTestsFromGroups, indexOfSmallestGroup, withoutEmptyGroups } from '../../lib/workers/distributor.js'
import { WorkerObject, buildOverriddenConfig, createWorkerObjects, serializeWorkerOptions } from '../../lib/workers/workerObject.js'
import { TestStateTracker, routeWorkerEvent, tagWithRun } from '../../lib/workers/eventRouter.js'
import { computeStaggerDelay, createWorkerWatchdog, scheduleAutoExit } from '../../lib/workers/threadRunner.js'

const makeTest = (uid, title) => ({
  uid,
  title,
  fullTitle: () => title,
})

const makeMockMocha = (suites, options = {}) => ({
  options,
  suite: {
    suites: suites.map(tests => ({ tests })),
    eachTest(fn) {
      for (const tests of suites) {
        for (const test of tests) fn(test)
      }
    },
  },
})

describe('Worker modules', () => {
  describe('distributor', () => {
    it('indexOfSmallestGroup finds the true minimum across 3+ groups', () => {
      expect(indexOfSmallestGroup([[1], [1, 2, 3], [1, 2]])).to.equal(0)
      expect(indexOfSmallestGroup([[1, 2, 3], [1], [1, 2], [1, 2, 3, 4]])).to.equal(1)
      expect(indexOfSmallestGroup([[1, 2], [1, 2], [1]])).to.equal(2)
      expect(indexOfSmallestGroup([[], [1], [1, 2]])).to.equal(0)
    })

    it('withoutEmptyGroups keeps non-empty groups or a single empty fallback', () => {
      expect(withoutEmptyGroups([['a'], [], ['b']])).to.deep.equal([['a'], ['b']])
      expect(withoutEmptyGroups([[], [], []])).to.deep.equal([[]])
    })

    it('distributeTestsRoundRobin respects grep, invert, and serial exclusions', () => {
      const mocha = makeMockMocha([[makeTest('t1', 'Suite: alpha'), makeTest('t2', 'Suite: beta @serial'), makeTest('t3', 'Suite: gamma'), makeTest('t4', 'Suite: delta')]], { grep: /alpha|beta|gamma/, invert: false })

      const serialUids = collectSerialTestUids(mocha, '@serial')
      expect(serialUids).to.deep.equal(['t2'])

      const groups = distributeTestsRoundRobin(mocha, 2, new Set(serialUids))
      expect(groups).to.deep.equal([['t1'], ['t3']])
    })

    it('distributeSuitesGreedy balances suites into the smallest bucket', () => {
      const mocha = makeMockMocha([[makeTest('a1', 'A: 1')], [makeTest('b1', 'B: 1'), makeTest('b2', 'B: 2'), makeTest('b3', 'B: 3')], [makeTest('c1', 'C: 1'), makeTest('c2', 'C: 2')], [makeTest('d1', 'D: 1')]])

      const groups = distributeSuitesGreedy(mocha, 3)
      // Suite A(1) -> g0 [1], Suite B(3) -> g1 [3], Suite C(2) -> g2 [2], Suite D(1) -> smallest is g0 [2]
      expect(groups).to.deep.equal([
        ['a1', 'd1'],
        ['b1', 'b2', 'b3'],
        ['c1', 'c2'],
      ])
    })

    it('excludeSerialTestsFromGroups drops serial tests and emptied groups', () => {
      expect(excludeSerialTestsFromGroups([['t1', 't2'], ['t3']], ['t3'])).to.deep.equal([['t1', 't2']])
      expect(createEmptyGroups(3)).to.deep.equal([[], [], []])
    })
  })

  describe('workerObject', () => {
    it('addConfig strips customLocatorStrategies without mutating input and merges helpers', () => {
      const worker = new WorkerObject(0)
      const base = {
        helpers: {
          WebDriver: {
            browser: 'chrome',
            customLocatorStrategies: { byData: () => {} },
          },
        },
      }

      worker.addConfig(base)
      worker.addConfig({ helpers: { FileSystem: {} } })

      expect(base.helpers.WebDriver.customLocatorStrategies).to.be.an('object')
      const parsed = JSON.parse(worker.options.override)
      expect(parsed.helpers.WebDriver).to.deep.equal({ browser: 'chrome' })
      expect(parsed.helpers.FileSystem).to.deep.equal({})
    })

    it('addOptions merges options.override instead of clobbering addConfig', () => {
      const worker = new WorkerObject(0)
      worker.addConfig({ tests: './*_test.js', helpers: { FileSystem: {} } })
      worker.addOptions({
        debug: true,
        override: JSON.stringify({ helpers: { Custom: { require: './custom.js' } } }),
      })

      expect(worker.options.debug).to.equal(true)
      const parsed = JSON.parse(worker.options.override)
      expect(parsed.tests).to.equal('./*_test.js')
      expect(parsed.helpers).to.deep.equal({
        FileSystem: {},
        Custom: { require: './custom.js' },
      })
    })

    it('serializeWorkerOptions keeps only non-private primitive options', () => {
      expect(
        serializeWorkerOptions({
          debug: true,
          grep: 'foo',
          retries: 2,
          _internal: 'skip',
          fn: () => {},
          nested: { a: 1 },
        }),
      ).to.deep.equal({ debug: true, grep: 'foo', retries: 2 })
    })

    it('buildOverriddenConfig preserves base tests when workerConfig.tests is undefined', () => {
      const base = { tests: './*_test.js', helpers: { Playwright: { browser: 'chromium' } } }
      const result = buildOverriddenConfig({ browser: { browser: 'firefox' } }, base)
      expect(result.tests).to.equal('./*_test.js')
      expect(result.helpers.Playwright.browser).to.equal('firefox')
      expect(base.helpers.Playwright.browser).to.equal('chromium')
    })

    it('createWorkerObjects handles multi-run configs with non-junit mocha reporterOptions without mutating base config', () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cjs-worker-obj-'))
      try {
        const baseConfig = {
          output: './output',
          tests: './*_test.js',
          helpers: { FakeDriver: { browser: 'chrome' } },
          mocha: {
            reporterOptions: {
              'custom-reporter': { enabled: true },
            },
          },
          multiple: {
            dev: { browsers: ['chromium', 'webkit'] },
          },
        }

        const workers = createWorkerObjects([['t1']], baseConfig, tmpDir, {}, ['dev'])
        expect(workers).to.have.lengthOf(2)
        expect(baseConfig.output).to.equal('./output')
        expect(workers[0].runOutputDir).to.equal(path.resolve(tmpDir, './output/dev_chromium1'))
        expect(workers[1].runOutputDir).to.equal(path.resolve(tmpDir, './output/dev_webkit1'))
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true })
      }
    })
  })

  describe('eventRouter', () => {
    it('tagWithRun suffixes test UIDs and sets outputDir idempotently', () => {
      const message = {
        event: event.all.result,
        data: {
          uid: 'u1',
          tests: [{ uid: 't1' }, { uid: 't2', outputDir: '/already/set' }],
        },
      }
      tagWithRun(message, '/tmp/output/dev_chromium1')

      expect(message.data.outputDir).to.equal('/tmp/output/dev_chromium1')
      expect(message.data.uid).to.equal('u1@dev_chromium1')
      expect(message.data.tests[0]).to.deep.equal({ uid: 't1@dev_chromium1', outputDir: '/tmp/output/dev_chromium1' })
      expect(message.data.tests[1]).to.deep.equal({ uid: 't2', outputDir: '/already/set' })
    })

    it('TestStateTracker emits retry sequences and final-only non-retry states', () => {
      const tracker = new TestStateTracker()
      const emitter = new EventEmitter()
      const emitted = []
      const added = []

      emitter.on(event.test.failed, test => emitted.push(['failed', test.title]))
      emitter.on(event.test.passed, test => emitted.push(['passed', test.title]))

      const result = { addTest: test => added.push(test.title) }

      // Retry pattern: fail then pass
      tracker.record('retry-1', { uid: 'retry-1', title: 'flaky', state: 'failed', err: { message: 'boom' } }, 1)
      tracker.record('retry-1', { uid: 'retry-1', title: 'flaky', state: 'passed' }, 1)

      // Non-retry failure: two failure events -> only final state emitted
      tracker.record('fail-1', { uid: 'fail-1', title: 'broken', state: 'failed', err: { message: 'e1' } }, 2)
      tracker.record('fail-1', { uid: 'fail-1', title: 'broken', state: 'failed', err: { message: 'e2' } }, 2)

      tracker.flush(emitter, result)

      expect(added).to.deep.equal(['flaky', 'broken'])
      expect(emitted).to.deep.equal([
        ['failed', 'flaky'],
        ['passed', 'flaky'],
        ['failed', 'broken'],
      ])
    })

    it('routeWorkerEvent forwards hook failures immediately and invokes onAllResult', () => {
      Container.clear()
      Container.result().reset()
      const emitter = new EventEmitter()
      const failedTests = []
      let allResultCalled = false

      emitter.on(event.test.failed, test => failedTests.push(test))

      routeWorkerEvent(
        {
          event: event.test.failed,
          workerIndex: 1,
          data: { title: 'hook test', hookName: 'BeforeSuite' },
        },
        { emitter, testStates: new TestStateTracker() },
      )
      expect(failedTests).to.have.lengthOf(1)

      routeWorkerEvent(
        {
          event: event.all.result,
          workerIndex: 1,
          data: { stats: { passes: 2, failures: 0, tests: 2 } },
        },
        {
          emitter,
          testStates: new TestStateTracker(),
          onAllResult: () => {
            allResultCalled = true
          },
        },
      )
      expect(allResultCalled).to.equal(true)
      expect(Container.result().stats.passes).to.equal(2)
    })
  })

  describe('threadRunner', () => {
    it('computeStaggerDelay respects zero and caps total stagger window', () => {
      expect(computeStaggerDelay({ workerInitializationDelay: 0 }, 10)).to.equal(0)
      expect(computeStaggerDelay({ workerInitializationDelay: 500, workerInitializationMaxDelay: 1000 }, 6)).to.equal(200)
      expect(computeStaggerDelay({ workerInitializationDelay: 100, workerInitializationMaxDelay: 1000 }, 3)).to.equal(100)
    })

    it('createWorkerWatchdog uses adaptive interval and leaves zero timers after stop', () => {
      const clock = sinon.useFakeTimers()
      const consoleStub = sinon.stub(console, 'error')
      try {
        const terminated = []
        const worker = { terminate: () => terminated.push(Date.now()) }
        const watchdog = createWorkerWatchdog(worker, {
          timeoutMs: 1000,
          getCurrentTest: () => 'slow test',
        })

        // Activity resets deadline
        clock.tick(600)
        watchdog.touch()
        clock.tick(600)
        expect(terminated).to.have.lengthOf(0)

        // Exceeds timeoutMs after last touch (next 500ms poll is at t=2000 -> elapsed=1400 > 1000)
        clock.tick(900)
        expect(terminated).to.have.lengthOf(1)
        expect(clock.countTimers()).to.equal(0)

        // Stopping a healthy watchdog clears its timer immediately
        const watchdog2 = createWorkerWatchdog(worker, { timeoutMs: 1000 })
        watchdog2.stop()
        expect(clock.countTimers()).to.equal(0)
      } finally {
        consoleStub.restore()
        clock.restore()
      }
    })

    it('scheduleAutoExit cancels cleanly before firing and honors timeout=0', () => {
      const clock = sinon.useFakeTimers()
      const prevEnv = process.env.CODECEPT_AUTO_EXIT_TIMEOUT
      try {
        delete process.env.CODECEPT_AUTO_EXIT_TIMEOUT
        let terminated = false
        let autoFlag = false
        const worker = { terminate: () => (terminated = true) }

        const cancel = scheduleAutoExit(worker, () => (autoFlag = true))
        cancel()
        clock.tick(5000)
        expect(terminated).to.equal(false)
        expect(autoFlag).to.equal(false)
        expect(clock.countTimers()).to.equal(0)

        process.env.CODECEPT_AUTO_EXIT_TIMEOUT = '0'
        scheduleAutoExit(worker, () => (autoFlag = true))
        clock.tick(5000)
        expect(terminated).to.equal(false)
        expect(clock.countTimers()).to.equal(0)
      } finally {
        if (prevEnv === undefined) delete process.env.CODECEPT_AUTO_EXIT_TIMEOUT
        else process.env.CODECEPT_AUTO_EXIT_TIMEOUT = prevEnv
        clock.restore()
      }
    })
  })

  describe('Workers orchestration edge cases', () => {
    beforeEach(() => {
      Container.clear()
      Container.createMocha()
    })

    it('applies overrideConfig calls made before initialization', async () => {
      const workers = new Workers(1, {
        by: 'pool',
        testConfig: './test/data/sandbox/codecept.workers.conf.js',
      })
      workers.overrideConfig({ timeout: 4242 })
      await workers._ensureInitialized()

      const parsed = JSON.parse(workers.getWorkers()[0].options.override)
      expect(parsed.timeout).to.equal(4242)
    })

    it('resolves run() immediately without hanging when there are zero workers', async () => {
      const run = Object.assign(Object.create(Workers.prototype), {
        codecept: { config: {} },
        workers: [],
        numberOfWorkers: 0,
        closedWorkers: 0,
        errors: [],
      })

      let ended = false
      run.on('end', () => {
        ended = true
      })

      await run.run()
      expect(ended).to.equal(true)
    })
  })
})
