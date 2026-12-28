import { EventEmitter } from 'events'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { expect } from 'chai'
import sinon from 'sinon'
import event from '../../lib/event.js'
import Container from '../../lib/container.js'
import WorkerStorage from '../../lib/workerStorage.js'
import Workers from '../../lib/workers.js'
import { deepMerge } from '../../lib/utils.js'
import { collectSerialTestUids, createEmptyGroups, distributeSuitesGreedy, distributeTestsRoundRobin, excludeSerialTestsFromGroups, indexOfSmallestGroup, withoutEmptyGroups } from '../../lib/workers/distributor.js'
import { WorkerObject, buildOverriddenConfig, createWorkerObjects, sanitizeConfigForJson, serializeWorkerOptions } from '../../lib/workers/workerObject.js'
import { TestStateTracker, routeWorkerEvent, tagWithRun } from '../../lib/workers/eventRouter.js'
import { computeStaggerDelay, createWorkerWatchdog, resolveWorkerTimeout, scheduleAutoExit } from '../../lib/workers/threadRunner.js'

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
      const mocha = makeMockMocha([[makeTest('t1', 'Suite: alpha'), makeTest('t2', 'Suite: beta @serial'), makeTest('t3', 'Suite: gamma'), makeTest('t4', 'Suite: delta')]], {
        grep: /alpha|beta|gamma/,
        invert: false,
      })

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

    it('preserves function-valued config (e.g. hooks arrays) when merging CLI overrides in child worker', () => {
      const myHook = () => 'ran'
      const baseConfig = {
        tests: './*_test.js',
        hooks: [myHook],
        bootstrap: async () => {},
        plugins: {
          custom: {
            enabled: true,
            pattern: /^match/,
            callback: () => {},
          },
        },
      }

      const worker = new WorkerObject(0)
      worker.addConfig(baseConfig)
      worker.addOptions({ override: JSON.stringify({ timeout: 5000 }) })

      const serializedOverride = JSON.parse(worker.options.override)
      expect(serializedOverride).to.not.have.property('hooks')
      expect(serializedOverride).to.not.have.property('bootstrap')
      expect(serializedOverride.plugins.custom).to.deep.equal({ enabled: true })
      expect(serializedOverride.timeout).to.equal(5000)

      // Simulating child worker merging baseConfig loaded from disk with options.override
      const childLoadedConfig = {
        tests: './*_test.js',
        hooks: [myHook],
        bootstrap: baseConfig.bootstrap,
        plugins: {
          custom: {
            enabled: true,
            pattern: /^match/,
            callback: baseConfig.plugins.custom.callback,
          },
        },
      }
      const childFinalConfig = deepMerge(childLoadedConfig, serializedOverride)
      expect(childFinalConfig.hooks).to.deep.equal([myHook])
      expect(childFinalConfig.bootstrap).to.equal(baseConfig.bootstrap)
      expect(childFinalConfig.plugins.custom.pattern).to.be.instanceOf(RegExp)
      expect(childFinalConfig.plugins.custom.callback).to.equal(baseConfig.plugins.custom.callback)
      expect(childFinalConfig.timeout).to.equal(5000)
    })

    it('sanitizeConfigForJson preserves shared non-circular references while omitting cycles', () => {
      const shared = { a: 1 }
      const circular = { name: 'loop' }
      circular.self = circular

      const cleaned = sanitizeConfigForJson({ left: shared, right: shared, circular })
      expect(cleaned.left).to.deep.equal({ a: 1 })
      expect(cleaned.right).to.deep.equal({ a: 1 })
      expect(cleaned.circular).to.deep.equal({ name: 'loop' })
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

    it('buildOverriddenConfig applies the empty features of a chunk without feature files', () => {
      const base = { tests: './*_test.js', gherkin: { features: './features/*.feature' }, helpers: {} }
      const result = buildOverriddenConfig({ tests: './a_test.js', gherkin: { features: '' } }, base)
      expect(result.gherkin.features).to.equal('')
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

    it('createWorkerObjects scopes extensionless and bare mochaFile paths per browser run', () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cjs-worker-junit-'))
      try {
        const baseConfig = {
          output: './output',
          tests: './*_test.js',
          helpers: { FakeDriver: { browser: 'chrome' } },
          mocha: {
            reporterOptions: {
              'mocha-junit-reporter': {
                options: { mochaFile: 'output/junit-results' },
              },
            },
          },
          multiple: {
            dev: { browsers: ['chromium', 'webkit'] },
          },
        }

        const workers = createWorkerObjects([['t1']], baseConfig, tmpDir, {}, ['dev'])
        const chromiumCfg = JSON.parse(workers[0].options.override)
        const webkitCfg = JSON.parse(workers[1].options.override)

        expect(chromiumCfg.mocha.reporterOptions['mocha-junit-reporter'].options.mochaFile).to.equal(path.join('output', 'dev_chromium1', 'junit-results'))
        expect(webkitCfg.mocha.reporterOptions['mocha-junit-reporter'].options.mochaFile).to.equal(path.join('output', 'dev_webkit1', 'junit-results'))
        expect(baseConfig.mocha.reporterOptions['mocha-junit-reporter'].options.mochaFile).to.equal('output/junit-results')

        // Bare filename without directory prefix
        const bareConfig = {
          ...baseConfig,
          mocha: {
            reporterOptions: {
              'mocha-junit-reporter': {
                options: { mochaFile: 'junit-results' },
              },
            },
          },
        }
        const bareWorkers = createWorkerObjects([['t1']], bareConfig, tmpDir, {}, ['dev'])
        const bareChromium = JSON.parse(bareWorkers[0].options.override)
        expect(bareChromium.mocha.reporterOptions['mocha-junit-reporter'].options.mochaFile).to.equal(path.join('dev_chromium1', 'junit-results'))
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true })
      }
    })

    it('createWorkerObjects applies global output overrides before deriving per-run output paths', () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cjs-worker-override-out-'))
      try {
        const baseConfig = {
          output: './output',
          tests: './*_test.js',
          helpers: { FakeDriver: { browser: 'chrome' } },
          multiple: {
            dev: { browsers: ['chromium', 'webkit'] },
          },
        }

        const workers = createWorkerObjects([['t1']], baseConfig, tmpDir, { override: JSON.stringify({ output: './results', timeout: 3333 }) }, ['dev'])
        expect(workers).to.have.lengthOf(2)

        const chromiumCfg = JSON.parse(workers[0].options.override)
        const webkitCfg = JSON.parse(workers[1].options.override)

        expect(chromiumCfg.output).to.equal(`./results${path.sep}dev_chromium1`)
        expect(webkitCfg.output).to.equal(`./results${path.sep}dev_webkit1`)
        expect(chromiumCfg.timeout).to.equal(3333)
        expect(webkitCfg.timeout).to.equal(3333)
        expect(workers[0].runOutputDir).to.equal(path.resolve(tmpDir, './results/dev_chromium1'))
        expect(workers[1].runOutputDir).to.equal(path.resolve(tmpDir, './results/dev_webkit1'))
        expect(fs.existsSync(workers[0].runOutputDir)).to.equal(true)
        expect(fs.existsSync(workers[1].runOutputDir)).to.equal(true)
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

    it('resolveWorkerTimeout falls back to default 5m for unparseable or non-positive values', () => {
      const prevEnv = process.env.CODECEPT_WORKER_TIMEOUT
      try {
        delete process.env.CODECEPT_WORKER_TIMEOUT
        expect(resolveWorkerTimeout()).to.equal(300000)
        expect(resolveWorkerTimeout(NaN)).to.equal(300000)
        expect(resolveWorkerTimeout(Infinity)).to.equal(300000)
        expect(resolveWorkerTimeout(0)).to.equal(300000)
        expect(resolveWorkerTimeout(-100)).to.equal(300000)
        expect(resolveWorkerTimeout(1500)).to.equal(1500)

        process.env.CODECEPT_WORKER_TIMEOUT = 'not-a-duration'
        expect(resolveWorkerTimeout()).to.equal(300000)

        process.env.CODECEPT_WORKER_TIMEOUT = '-5s'
        expect(resolveWorkerTimeout()).to.equal(300000)

        process.env.CODECEPT_WORKER_TIMEOUT = '2s'
        expect(resolveWorkerTimeout()).to.equal(2000)
      } finally {
        if (prevEnv === undefined) delete process.env.CODECEPT_WORKER_TIMEOUT
        else process.env.CODECEPT_WORKER_TIMEOUT = prevEnv
      }
    })

    it('createWorkerWatchdog falls back cleanly on invalid CODECEPT_WORKER_TIMEOUT without 1ms spin', () => {
      const clock = sinon.useFakeTimers()
      const consoleStub = sinon.stub(console, 'error')
      const prevEnv = process.env.CODECEPT_WORKER_TIMEOUT
      try {
        process.env.CODECEPT_WORKER_TIMEOUT = 'unparseable'
        let terminated = 0
        const worker = { terminate: () => (terminated += 1) }

        const watchdog = createWorkerWatchdog(worker)
        clock.tick(299000)
        expect(terminated).to.equal(0)

        // Default timeout is 300s (5m); next 30s check at 330s terminates the hanging worker
        clock.tick(31000)
        expect(terminated).to.equal(1)
        expect(clock.countTimers()).to.equal(0)
        watchdog.stop()
      } finally {
        if (prevEnv === undefined) delete process.env.CODECEPT_WORKER_TIMEOUT
        else process.env.CODECEPT_WORKER_TIMEOUT = prevEnv
        consoleStub.restore()
        clock.restore()
      }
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

  describe('Workers orchestration edge cases', function () {
    this.timeout(20000)

    beforeEach(async () => {
      await Container.clear()
      Container.result().reset()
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

    it('applies pending test overrides before parent test discovery so worker UIDs match', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cjs-worker-override-tests-'))
      try {
        fs.writeFileSync(path.join(tmpDir, 'original_test.js'), `Feature('Original')\nScenario('original scenario', () => {})\n`)
        fs.writeFileSync(path.join(tmpDir, 'override_test.js'), `Feature('Overridden')\nScenario('overridden scenario', () => {})\n`)
        fs.writeFileSync(path.join(tmpDir, 'codecept.conf.js'), `export const config = { tests: './original_test.js', output: './output', helpers: {} }\n`)

        const workers = new Workers(1, {
          by: 'test',
          testConfig: path.join(tmpDir, 'codecept.conf.js'),
        })
        workers.overrideConfig({ tests: './override_test.js' })

        const passedTitles = []
        workers.on(event.test.passed, test => passedTitles.push(test.title))

        await workers.run()

        expect(workers.codecept.testFiles.map(f => path.basename(f))).to.deep.equal(['override_test.js'])
        expect(passedTitles).to.deep.equal(['overridden scenario'])
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true })
      }
    })

    it('applies queued overrideConfig calls to manually spawned workers', () => {
      const workers = new Workers(null, {
        by: 'test',
        testConfig: './test/data/sandbox/codecept.workers.conf.js',
      })
      workers.overrideConfig({ timeout: 4242 })

      const manualWorker = workers.spawn()
      const parsed = JSON.parse(manualWorker.options.override)
      expect(parsed.timeout).to.equal(4242)
    })

    it('preserves per-run output paths when global output overrides are applied in multi-run mode', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cjs-worker-multirun-out-'))
      try {
        fs.writeFileSync(path.join(tmpDir, 'sample_test.js'), `Feature('Sample')\nScenario('one', () => {})\n`)
        fs.writeFileSync(
          path.join(tmpDir, 'codecept.conf.js'),
          `export const config = {
            tests: './sample_test.js',
            output: './output',
            helpers: { FileSystem: {} },
            multiple: { dev: { browsers: ['chromium', 'webkit'] } },
          }\n`,
        )

        const workers = new Workers(1, {
          by: 'pool',
          testConfig: path.join(tmpDir, 'codecept.conf.js'),
          selectedRuns: ['dev'],
          options: { override: JSON.stringify({ output: './results' }) },
        })
        workers.overrideConfig({ output: './results', timeout: 7777 })
        await workers._ensureInitialized()

        const [w1, w2] = workers.getWorkers()
        const cfg1 = JSON.parse(w1.options.override)
        const cfg2 = JSON.parse(w2.options.override)

        expect(cfg1.output).to.equal(`./results${path.sep}dev_chromium1`)
        expect(cfg2.output).to.equal(`./results${path.sep}dev_webkit1`)
        expect(cfg1.timeout).to.equal(7777)
        expect(w1.runOutputDir).to.equal(path.resolve(tmpDir, './results/dev_chromium1'))
        expect(w2.runOutputDir).to.equal(path.resolve(tmpDir, './results/dev_webkit1'))
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true })
      }
    })

    it('fails empty runs under CI=true unless DONT_FAIL_ON_EMPTY_RUN is set', async () => {
      const prevCI = process.env.CI
      const prevDontFail = process.env.DONT_FAIL_ON_EMPTY_RUN
      const prevExitCode = process.exitCode

      const createEmptyRun = () =>
        Object.assign(Object.create(Workers.prototype), {
          codecept: { config: {} },
          workers: [],
          numberOfWorkers: 0,
          closedWorkers: 0,
          errors: [],
        })

      try {
        // CI unset: resolves cleanly without failing
        delete process.env.CI
        delete process.env.DONT_FAIL_ON_EMPTY_RUN
        const localRun = createEmptyRun()
        let ended = false
        localRun.on('end', () => (ended = true))
        await localRun.run()
        expect(ended).to.equal(true)
        expect(localRun.isFailed()).to.equal(false)
        expect(process.exitCode).to.equal(0)

        // CI=true without opt-out: fails the run
        process.env.CI = 'true'
        delete process.env.DONT_FAIL_ON_EMPTY_RUN
        const ciRun = createEmptyRun()
        await ciRun.run()
        expect(ciRun.isFailed()).to.equal(true)
        expect(process.exitCode).to.equal(1)

        // CI=true with DONT_FAIL_ON_EMPTY_RUN: passes
        process.env.CI = 'true'
        process.env.DONT_FAIL_ON_EMPTY_RUN = 'true'
        const optOutRun = createEmptyRun()
        await optOutRun.run()
        expect(optOutRun.isFailed()).to.equal(false)
        expect(process.exitCode).to.equal(0)
      } finally {
        if (prevCI === undefined) delete process.env.CI
        else process.env.CI = prevCI
        if (prevDontFail === undefined) delete process.env.DONT_FAIL_ON_EMPTY_RUN
        else process.env.DONT_FAIL_ON_EMPTY_RUN = prevDontFail
        process.exitCode = prevExitCode
      }
    })

    it('exposes shared primitive values from main via inject() in worker threads without proxy wrapping', async () => {
      const shareStub = sinon.stub(WorkerStorage, 'share')
      try {
        Container.share({ fromMain: true }, { local: true })
        expect(Container.support().fromMain).to.equal(true)
        expect(shareStub.called).to.equal(false)
      } finally {
        shareStub.restore()
      }

      // End-to-end check inside a real worker thread
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cjs-worker-share-'))
      try {
        fs.writeFileSync(
          path.join(tmpDir, 'share_check_test.js'),
          `import assert from 'node:assert/strict'
Feature('Share local check')
Scenario('receives primitive boolean from main', async () => {
  await new Promise(resolve => setTimeout(resolve, 100))
  assert.strictEqual(inject().fromMain, true)
})
`,
        )
        fs.writeFileSync(path.join(tmpDir, 'codecept.conf.js'), `export const config = { tests: './share_check_test.js', output: './output', helpers: {} }\n`)

        const workers = new Workers(1, {
          by: 'test',
          testConfig: path.join(tmpDir, 'codecept.conf.js'),
        })

        const passed = []
        workers.on(event.test.passed, test => passed.push(test.title))
        workers.on(event.test.started, () => {
          WorkerStorage.share({ fromMain: true })
        })

        await workers.run()
        expect(workers.isFailed()).to.equal(false)
        expect(passed).to.deep.equal(['receives primitive boolean from main'])
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true })
      }
    })

    it('preserves function-valued config hooks inside real worker threads when CLI --override is set', async () => {
      const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cjs-worker-hooks-'))
      const markerFile = path.join(tmpDir, 'hook-ran.txt')
      try {
        fs.writeFileSync(
          path.join(tmpDir, 'hook_check_test.js'),
          `import fs from 'node:fs'
import assert from 'node:assert/strict'
Feature('Function hook preservation')
Scenario('config hook still runs with unrelated override', () => {
  assert.strictEqual(fs.existsSync(${JSON.stringify(markerFile)}), true)
})
`,
        )
        fs.writeFileSync(
          path.join(tmpDir, 'codecept.conf.js'),
          `import fs from 'node:fs'
import { isMainThread } from 'node:worker_threads'
const customHook = () => {
  if (!isMainThread) fs.writeFileSync(${JSON.stringify(markerFile)}, 'ok')
}
export const config = {
  tests: './hook_check_test.js',
  output: './output',
  helpers: {},
  hooks: [customHook],
}
`,
        )

        const workers = new Workers(1, {
          by: 'test',
          testConfig: path.join(tmpDir, 'codecept.conf.js'),
          options: { override: JSON.stringify({ timeout: 5000 }) },
        })

        const passed = []
        workers.on(event.test.passed, test => passed.push(test.title))

        await workers.run()
        expect(workers.isFailed()).to.equal(false)
        expect(passed).to.deep.equal(['config hook still runs with unrelated override'])
      } finally {
        fs.rmSync(tmpDir, { recursive: true, force: true })
      }
    })
  })
})
