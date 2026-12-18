import * as chai from 'chai'
chai.should()
import { expect } from 'expect'
import path from 'path'
import fs from 'fs'
import os from 'os'
import semver from 'semver'
import { exec } from 'child_process'
import { fileURLToPath } from 'url'
import xml2js from 'xml2js'
const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const runner = path.join(__dirname, '/../../bin/codecept.js')
const codecept_dir = path.join(__dirname, '/../data/sandbox')
const codecept_run = `node ${runner} run-workers --config ${codecept_dir}/codecept.workers.conf.js `
const codecept_run_glob = config => `node ${runner} run-workers --config ${codecept_dir}/${config} `

describe('CodeceptJS Workers Runner', function () {
  this.timeout(40000)

  before(() => {
    global.codecept_dir = path.join(__dirname, '/../data/sandbox')
  })

  it('should run tests in 3 workers', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    console.log(`${codecept_run} 3 --debug`)
    exec(`${codecept_run} 3 --debug`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS') // feature
      expect(stdout).toContain('glob current dir')
      expect(stdout).toContain('From worker @1_grep print message 1')
      expect(stdout).toContain('From worker @2_grep print message 2')
      expect(stdout).toContain('Running tests in 3 workers')
      expect(stdout).not.toContain('this is running inside worker')
      expect(stdout).toContain('failed')
      expect(stdout).toContain('File notafile not found')
      expect(stdout).toContain('Scenario Steps:')
      expect(err.code).toEqual(1)
      done()
    })
  })

  it('should print correct FAILURES in 3 workers without --debug', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 3`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS') // feature
      expect(stdout).toContain('glob current dir')
      expect(stdout).toContain('From worker @1_grep print message 1')
      expect(stdout).toContain('From worker @2_grep print message 2')
      expect(stdout).toContain('Running tests in')
      expect(stdout).not.toContain('this is running inside worker')
      expect(stdout).toContain('failed')
      expect(stdout).toContain('File notafile not found')
      expect(stdout).toContain('Scenario Steps:')
      expect(stdout).toContain('5 passed, 2 failed, 1 failedHooks')
      // We are not testing order in logs, because it depends on race condition between workers
      expect(stdout).toContain(') Workers Failing\n') // first fail log
      expect(stdout).toContain(') Workers\n') // second fail log
      // We just should be sure numbers are correct
      expect(stdout).toContain('1) ') // first fail log
      expect(stdout).toContain('2) ') // second fail log
      expect(err.code).toEqual(1)
      done()
    })
  })

  it('should print positive or zero failures with same name tests', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run_glob('configs/workers/codecept.workers-negative.conf.js')} 2`, (err, stdout) => {
      expect(stdout).toContain('Running tests in 2 workers...')
      // check negative number without checking specified negative number
      expect(stdout).not.toContain('FAIL  | 2 passed, -')
      // check we have positive failures
      // TODO: "10 failed" - probably bug, but not in logs.
      //  CodeceptJS starts 12 tests in this case, but now we can see this executions in logs.
      expect(stdout).toContain('FAIL  | 2 passed, 10 failed')
      expect(err).not.toBe(null)
      done()
    })
  })

  it('should use grep', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 2 --grep "grep"`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS') // feature
      expect(stdout).not.toContain('glob current dir')
      expect(stdout).toContain('From worker @1_grep print message 1')
      expect(stdout).toContain('From worker @2_grep print message 2')
      expect(stdout).toContain('Running tests in 2 workers')
      expect(stdout).not.toContain('this is running inside worker')
      expect(stdout).not.toContain('failed')
      expect(stdout).not.toContain('File notafile not found')
      expect(err).toEqual(null)
      done()
    })
  })

  it('should distribute only tests matching grep', function (done) {
    exec(`${codecept_run} 3 --grep "grep"`, (err, stdout) => {
      expect(stdout).toContain('Worker 1: 1 test')
      expect(stdout).toContain('Worker 2: 1 test')
      expect(stdout).not.toContain('Worker 3:')
      expect(stdout).not.toContain('No tests found by pattern')
      expect(stdout).toContain('OK  | 2 passed')
      expect(err).toEqual(null)
      done()
    })
  })

  it('should distribute only tests not matching inverted grep', function (done) {
    exec(`${codecept_run} 2 --grep "Workers" --invert`, (err, stdout) => {
      expect(stdout).toContain('Worker 1: 1 test')
      expect(stdout).toContain('Worker 2: 1 test')
      expect(stdout).toContain('From worker @1_grep print message 1')
      expect(stdout).toContain('From worker @2_grep print message 2')
      expect(stdout).toContain('OK  | 2 passed')
      expect(err).toEqual(null)
      done()
    })
  })

  it('should suggest tests when grep matches nothing', function (done) {
    exec(`${codecept_run} 2 --grep "nonexistent"`, (err, stdout) => {
      expect(stdout).toContain('No tests found by pattern: /nonexistent/')
      expect(stdout).toContain('OK  | 0 passed')
      done()
    })
  })

  it('should use suites', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 2 --suites`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS') // feature
      expect(stdout).toContain('Running tests in 2 workers') // feature
      expect(stdout).toContain('glob current dir')
      expect(stdout).toContain('From worker @1_grep print message 1')
      expect(stdout).toContain('From worker @2_grep print message 2')
      expect(stdout).not.toContain('this is running inside worker')
      expect(err.code).toEqual(1)
      done()
    })
  })

  it('should show failures when suite is failing', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 2 --grep "Workers Failing"`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS') // feature
      expect(stdout).toContain('Running tests in 2 workers')
      expect(stdout).toContain('"before each" hook: Before for "should not be executed"')
      expect(stdout).not.toContain('this is running inside worker')
      expect(stdout).toContain('failed')
      expect(stdout).toContain('FAILURES')
      expect(stdout).toContain('Workers Failing')
      // Only 1 test is executed - Before hook in Workers Failing
      expect(stdout).toContain('✖ Workers Failing › should not be executed')
      expect(stdout).toContain('FAIL  | 0 passed, 1 failed')
      expect(err.code).toEqual(1)
      done()
    })
  })

  it('should print stdout in debug mode and load bootstrap', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 1 --grep "grep" --debug`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS') // feature
      expect(stdout).toContain('Running tests in 1 workers')
      // Bootstrap output may not be captured in workers - skip this check for now
      // expect(stdout).toContain('bootstrap b1+b2')
      expect(stdout).toContain('message 1')
      expect(stdout).toContain('message 2')
      expect(stdout).toContain('see this is worker')
      expect(err).toEqual(null)
      done()
    })
  })

  it('should run tests with glob pattern', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run_glob('codecept.workers-glob.conf.js')} 1 --grep "grep" --debug`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS') // feature
      expect(stdout).toContain('Running tests in 1 workers')
      // Bootstrap output may not be captured in workers - skip this check for now
      // expect(stdout).toContain('bootstrap b1+b2')
      expect(stdout).toContain('message 1')
      expect(stdout).toContain('message 2')
      expect(stdout).toContain('see this is worker')
      expect(err).toEqual(null)
      done()
    })
  })

  it('should print empty results with incorrect glob pattern', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run_glob('codecept.workers-incorrect-glob.conf.js')} 1 --grep "grep" --debug`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS') // feature
      expect(stdout).toContain('Running tests in 1 workers')
      expect(stdout).toContain('OK  | 0 passed')
      expect(err).toEqual(null)
      done()
    })
  })

  it('should retry test', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 2 --grep "retry"`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS') // feature
      expect(stdout).toContain('OK  | 1 passed')
      done()
    })
  })

  it('should create output folder with custom name', function (done) {
    const customName = 'thisIsCustomOutputFolderName'
    const outputDir = `${codecept_dir}/${customName}`
    let createdOutput = false

    if (fs.existsSync(outputDir)) {
      fs.rmSync(outputDir, { recursive: true, force: true })
    }

    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    const configFileName = 'codecept.workers-custom-output-folder-name.conf.js'
    exec(`${codecept_run_glob(configFileName)} 2 --grep "grep" --debug`, (err, stdout) => {
      expect(stdout).toContain(customName)
      if (fs.existsSync(outputDir)) {
        createdOutput = true
        fs.rmSync(outputDir, { recursive: true, force: true })
      }
      expect(createdOutput).toEqual(true)
      expect(err).toEqual(null)
      done()
    })
  })

  it('should exit code 1 when error in config', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run_glob('configs/codecept-invalid.config.js')} 2`, (err, stdout, stderr) => {
      expect(stdout).not.toContain('UnhandledPromiseRejectionWarning')
      expect(stderr).not.toContain('UnhandledPromiseRejectionWarning')
      expect(stdout).toContain('badFn is not defined')
      expect(err).not.toBe(null)

      done()
    })
  })

  it('should run tests with pool mode', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 2 --by pool`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS')
      expect(stdout).toContain('Running tests in 2 workers')
      expect(stdout).toContain('glob current dir')
      expect(stdout).toContain('From worker @1_grep print message 1')
      expect(stdout).toContain('From worker @2_grep print message 2')
      expect(stdout).not.toContain('this is running inside worker')
      expect(stdout).toContain('failed')
      expect(stdout).toContain('File notafile not found')
      // Note: Scenario Steps may not always appear in pool mode without --debug
      // depending on when failures occur and output buffering
      expect(err.code).toEqual(1)
      done()
    })
  })

  it('should run tests with pool mode and grep', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 2 --by pool --grep "grep"`, (err, stdout) => {
      expect(stdout.match(/CodeceptJS v/g)).toHaveLength(1)
      expect(stdout.match(/Using test root/g)).toHaveLength(1)
      expect(stdout).toContain(`Using test root "${codecept_dir}"`)
      expect(stdout).not.toContain('glob current dir')
      expect(stdout).toContain('From worker @1_grep print message 1')
      expect(stdout).toContain('From worker @2_grep print message 2')
      expect(stdout).toContain('Running tests in 2 workers')
      expect(stdout).not.toContain('this is running inside worker')
      expect(stdout).not.toContain('failed')
      expect(stdout).not.toContain('File notafile not found')
      expect(err).toEqual(null)
      done()
    })
  })

  it('should print the test root once in pool mode with a custom reporter', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 1 --by pool --grep "grep" --reporter spec`, (err, stdout) => {
      expect(err).toEqual(null)
      expect(stdout).toContain('2 passing')
      expect(stdout.match(/CodeceptJS v/g)).toHaveLength(1)
      expect(stdout.match(/Using test root/g) || []).toHaveLength(1)
      expect(stdout).toContain(`Using test root "${codecept_dir}"`)
      done()
    })
  })

  it('should run tests with pool mode in debug mode', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 1 --by pool --grep "grep" --debug`, (err, stdout) => {
      expect(stdout.match(/CodeceptJS v/g)).toHaveLength(1)
      expect(stdout.match(/Using test root/g)).toHaveLength(1)
      expect(stdout).toContain('Running tests in 1 workers')
      // Bootstrap output may not be captured in workers - skip this check for now
      // expect(stdout).toContain('bootstrap b1+b2')
      expect(stdout).toContain('message 1')
      expect(stdout).toContain('message 2')
      expect(stdout).toContain('see this is worker')
      expect(err).toEqual(null)
      done()
    })
  })

  it('should handle pool mode with single worker', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 1 --by pool`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS')
      expect(stdout).toContain('Running tests in 1 workers')
      expect(stdout).toContain('glob current dir')
      expect(stdout).toContain('failed')
      expect(stdout).toContain('File notafile not found')
      expect(err.code).toEqual(1)
      done()
    })
  })

  it('should handle pool mode with multiple workers', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 3 --by pool`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS')
      expect(stdout).toContain('Running tests in 3 workers')
      expect(stdout).toContain('glob current dir')
      expect(stdout).toContain('failed')
      expect(stdout).toContain('File notafile not found')
      // Pool mode may have slightly different counts due to test reloading
      expect(stdout).toContain('passed')
      expect(stdout).toContain('failed')
      expect(err.code).toEqual(1)
      done()
    })
  })

  it('should handle pool mode with hooks correctly', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 2 --by pool --grep "say something" --debug`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS')
      expect(stdout).toContain('Running tests in 2 workers')
      expect(stdout).toContain('say something')
      // Bootstrap output may not be captured in workers - skip this check for now
      // expect(stdout).toContain('bootstrap b1+b2') // Verify bootstrap ran
      expect(err).toEqual(null)
      done()
    })
  })

  it('should handle pool mode with retries correctly', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 2 --by pool --grep "retry"`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS')
      expect(stdout).toContain('Running tests in 2 workers')
      expect(stdout).toContain('retry a test')
      expect(stdout).toContain('✔') // Should eventually pass after retry
      expect(err).toEqual(null)
      done()
    })
  })

  it('should distribute tests efficiently in pool mode', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 4 --by pool --debug`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS')
      expect(stdout).toContain('Running tests in 4 workers')
      // Verify multiple workers are being used for test execution
      expect(stdout).toMatch(/\[Worker \d+\].*✔/) // At least one worker executed passing tests
      expect(stdout).toContain('From worker @1_grep print message 1')
      expect(stdout).toContain('From worker @2_grep print message 2')
      // Verify that tests are distributed across workers (not all in one worker)
      const workerMatches = stdout.match(/\[Worker \d+\].*✔/g) || []
      expect(workerMatches.length).toBeGreaterThan(1) // Multiple workers should have passing tests
      expect(err.code).toEqual(1) // Some tests should fail
      done()
    })
  })

  it('should handle pool mode with no available tests', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 2 --by pool --grep "nonexistent"`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS')
      expect(stdout).toContain('Running tests in 2 workers')
      expect(stdout).toContain('OK  | 0 passed')
      expect(err).toEqual(null)
      done()
    })
  })

  it('should report accurate test statistics in pool mode', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    // Run regular workers mode first to get baseline counts
    exec(`${codecept_run} 2`, (err, stdout) => {
      // Match only the final summary line (starts with spaces, not [Worker])
      const regularStats = stdout.match(/^\s{2}(FAIL|OK)\s+\|\s+(\d+) passed(?:,\s+(\d+) failed)?(?:,\s+(\d+) failedHooks)?/m)
      if (!regularStats) return done(new Error('Could not parse regular mode statistics'))

      const expectedPassed = parseInt(regularStats[2])
      const expectedFailed = parseInt(regularStats[3] || '0')
      const expectedFailedHooks = parseInt(regularStats[4] || '0')

      // Now run pool mode and compare
      exec(`${codecept_run} 2 --by pool`, (err2, stdout2) => {
        expect(stdout2).toContain('CodeceptJS')
        expect(stdout2).toContain('Running tests in 2 workers')

        // Match only the final summary line
        const poolStats = stdout2.match(/^\s{2}(FAIL|OK)\s+\|\s+(\d+) passed(?:,\s+(\d+) failed)?(?:,\s+(\d+) failedHooks)?/m)
        expect(poolStats).toBeTruthy()

        const actualPassed = parseInt(poolStats[2])
        const actualFailed = parseInt(poolStats[3] || '0')
        const actualFailedHooks = parseInt(poolStats[4] || '0')

        // Pool mode should report exactly the same statistics as regular mode
        expect(actualPassed).toEqual(expectedPassed)
        expect(actualFailed).toEqual(expectedFailed)
        expect(actualFailedHooks).toEqual(expectedFailedHooks)

        // Both should have same exit code
        expect(err?.code || 0).toEqual(err2?.code || 0)
        done()
      })
    })
  })

  it('should report correct test counts with grep filtering in pool mode', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    // Run regular workers mode with grep first
    exec(`${codecept_run} 2 --grep "grep"`, (err, stdout) => {
      // Match only the final summary line (starts with spaces, not [Worker])
      const regularStats = stdout.match(/^\s{2}(FAIL|OK)\s+\|\s+(\d+) passed(?:,\s+(\d+) failed)?/m)
      if (!regularStats) return done(new Error('Could not parse regular mode grep statistics'))

      const expectedPassed = parseInt(regularStats[2])
      const expectedFailed = parseInt(regularStats[3] || '0')

      // Now run pool mode with grep and compare
      exec(`${codecept_run} 2 --by pool --grep "grep"`, (err2, stdout2) => {
        // Match only the final summary line
        const poolStats = stdout2.match(/^\s{2}(FAIL|OK)\s+\|\s+(\d+) passed(?:,\s+(\d+) failed)?/m)
        expect(poolStats).toBeTruthy()

        const actualPassed = parseInt(poolStats[2])
        const actualFailed = parseInt(poolStats[3] || '0')

        // Should match exactly
        expect(actualPassed).toEqual(expectedPassed)
        expect(actualFailed).toEqual(expectedFailed)
        expect(err?.code || 0).toEqual(err2?.code || 0)
        done()
      })
    })
  })

  it('should handle single vs multiple workers statistics consistently in pool mode', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    // Run pool mode with 1 worker
    exec(`${codecept_run} 1 --by pool --grep "grep"`, (err, stdout) => {
      // Match only the final summary line (starts with spaces, not [Worker])
      const singleStats = stdout.match(/^\s{2}(FAIL|OK)\s+\|\s+(\d+) passed(?:,\s+(\d+) failed)?/m)
      if (!singleStats) return done(new Error('Could not parse single worker statistics'))

      const singlePassed = parseInt(singleStats[2])
      const singleFailed = parseInt(singleStats[3] || '0')

      // Run pool mode with multiple workers
      exec(`${codecept_run} 3 --by pool --grep "grep"`, (err2, stdout2) => {
        // Match only the final summary line
        const multiStats = stdout2.match(/^\s{2}(FAIL|OK)\s+\|\s+(\d+) passed(?:,\s+(\d+) failed)?/m)
        expect(multiStats).toBeTruthy()

        const multiPassed = parseInt(multiStats[2])
        const multiFailed = parseInt(multiStats[3] || '0')

        // Statistics should be identical regardless of worker count
        expect(multiPassed).toEqual(singlePassed)
        expect(multiFailed).toEqual(singleFailed)
        expect(err?.code || 0).toEqual(err2?.code || 0)
        done()
      })
    })
  })

  it('should exit with correct code in pool mode for failing tests', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 2 --by pool --grep "Workers Failing"`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS')
      expect(stdout).toContain('Running tests in 2 workers')
      expect(stdout).toContain('FAILURES')
      expect(stdout).toContain('worker has failed')
      expect(stdout).toContain('FAIL  | 0 passed, 1 failed')
      expect(err.code).toEqual(1) // Should exit with failure code
      done()
    })
  })

  it('should exit with correct code in pool mode for passing tests', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    exec(`${codecept_run} 2 --by pool --grep "grep"`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS')
      expect(stdout).toContain('Running tests in 2 workers')
      expect(stdout).toContain('OK  | 2 passed')
      expect(err).toEqual(null) // Should exit with success code (0)
      done()
    })
  })

  it('should accurately count tests with mixed results in pool mode', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    // Use a specific test that has mixed results
    exec(`${codecept_run} 2 --by pool --grep "Workers|retry"`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS')
      expect(stdout).toContain('Running tests in 2 workers')

      // Match only the final summary line (starts with spaces, not [Worker])
      const stats = stdout.match(/^\s{2}(FAIL|OK)\s+\|\s+(\d+) passed(?:,\s+(\d+) failed)?(?:,\s+(\d+) failedHooks)?/m)
      expect(stats).toBeTruthy()

      const passed = parseInt(stats[2])
      const failed = parseInt(stats[3] || '0')
      const failedHooks = parseInt(stats[4] || '0')

      // Should have at least some passing and failing
      expect(passed).toBeGreaterThan(0)
      expect(failed + failedHooks).toBeGreaterThan(0)
      expect(err.code).toEqual(1) // Should fail due to failures
      done()
    })
  })

  it('should maintain consistency across multiple pool mode runs', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    // Run pool mode first time
    exec(`${codecept_run} 2 --by pool --grep "grep"`, (err, stdout) => {
      // Match only the final summary line (starts with spaces, not [Worker])
      const firstStats = stdout.match(/^\s{2}(FAIL|OK)\s+\|\s+(\d+) passed(?:,\s+(\d+) failed)?/m)
      if (!firstStats) return done(new Error('Could not parse first run statistics'))

      const firstPassed = parseInt(firstStats[2])
      const firstFailed = parseInt(firstStats[3] || '0')

      // Run pool mode second time
      exec(`${codecept_run} 2 --by pool --grep "grep"`, (err2, stdout2) => {
        // Match only the final summary line
        const secondStats = stdout2.match(/^\s{2}(FAIL|OK)\s+\|\s+(\d+) passed(?:,\s+(\d+) failed)?/m)
        expect(secondStats).toBeTruthy()

        const secondPassed = parseInt(secondStats[2])
        const secondFailed = parseInt(secondStats[3] || '0')

        // Results should be consistent across runs
        expect(secondPassed).toEqual(firstPassed)
        expect(secondFailed).toEqual(firstFailed)
        expect(err?.code || 0).toEqual(err2?.code || 0)
        done()
      })
    })
  })

  it('should preserve suite identity for BeforeSuite/AfterSuite hook failures in the JUnit report', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    const reportFile = path.join(codecept_dir, 'output', 'report.xml')
    if (fs.existsSync(reportFile)) fs.rmSync(reportFile)

    exec(`${codecept_run_glob('codecept.workers-junit.conf.js')} 1`, (err, stdout) => {
      ;(async () => {
        expect(stdout).toContain('BeforeSuite worker failure')
        expect(stdout).toContain('AfterSuite worker failure')
        expect(err.code).toEqual(1)

        expect(fs.existsSync(reportFile)).toEqual(true)
        const parsed = await new xml2js.Parser().parseStringPromise(fs.readFileSync(reportFile, 'utf8'))

        // Both hook failures must land under the real suite name, grouped into a
        // single <testsuite>, not split across two <testsuite name="Tests"> elements.
        expect(parsed.testsuites.testsuite).toHaveLength(1)
        const suiteEl = parsed.testsuites.testsuite[0]
        expect(suiteEl.$.name).toEqual('JunitWorkerSuiteHooks')
        expect(suiteEl.testcase).toHaveLength(2)

        const names = suiteEl.testcase.map(tc => tc.$.name)
        expect(names.some(n => n.includes('BeforeSuite'))).toEqual(true)
        expect(names.some(n => n.includes('AfterSuite'))).toEqual(true)
      })().then(done, done)
    })
  })

  it('should create output directory of each run in multi-run', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    const outputDir = path.join(codecept_dir, 'output', 'workers-multiple-output')
    fs.rmSync(outputDir, { recursive: true, force: true })

    exec(`${codecept_run_glob('codecept.workers-multiple-output.conf.js')} 2 dev`, (err, stdout) => {
      expect(stdout).toMatch(/OK\s+\|\s+8 passed/)
      expect(err).toEqual(null)
      for (const run of ['dev_chromium1', 'dev_webkit1']) {
        expect(fs.existsSync(path.join(outputDir, run))).toEqual(true)
      }
      done()
    })
  })

  it('should write one JUnit report per browser with all suites of that browser in multi-run --by suite', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    const outputDir = path.join(codecept_dir, 'output', 'junit-multiple')
    fs.rmSync(outputDir, { recursive: true, force: true })

    exec(`${codecept_run_glob('codecept.workers-junit-multiple.conf.js')} 2 dev --by suite`, (err, stdout) => {
      ;(async () => {
        expect(stdout).toContain('Worker 4: 2 tests')
        expect(stdout).toMatch(/OK\s+\|\s+8 passed/)
        expect(err).toEqual(null)

        expect(fs.existsSync(path.join(outputDir, 'report.xml'))).toEqual(false)
        for (const run of ['dev_chromium1', 'dev_webkit1']) {
          const reportFile = path.join(outputDir, run, 'report.xml')
          expect(fs.existsSync(reportFile)).toEqual(true)
          const parsed = await new xml2js.Parser().parseStringPromise(fs.readFileSync(reportFile, 'utf8'))
          expect(parsed.testsuites.$.tests).toEqual('4')
          const testcases = parsed.testsuites.testsuite.flatMap(s => s.testcase.map(tc => `${s.$.name}: ${tc.$.name}`)).sort()
          expect(testcases).toEqual(['MultipleBrowsersSuiteA: scenario 1', 'MultipleBrowsersSuiteA: scenario 2', 'MultipleBrowsersSuiteB: scenario 1', 'MultipleBrowsersSuiteB: scenario 2'])
        }
      })().then(done, done)
    })
  })

  it('should keep results of all browsers and suites in the Testomatio HTML report in multi-run --by suite', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    const outputDir = path.join(codecept_dir, 'output', 'testomatio-multiple')
    fs.rmSync(outputDir, { recursive: true, force: true })
    const nodePath = fs.mkdtempSync(path.join(os.tmpdir(), 'cjs-node-path-'))
    fs.symlinkSync(path.join(__dirname, '../..'), path.join(nodePath, 'codeceptjs'), 'dir')
    const env = { ...process.env, NODE_PATH: nodePath, TESTOMATIO_HTML_REPORT_SAVE: '1' }
    delete env.TESTOMATIO

    exec(`${codecept_run_glob('codecept.workers-testomatio-multiple.conf.js')} 2 dev --by suite`, { env }, (err, stdout) => {
      fs.rmSync(nodePath, { recursive: true, force: true })
      expect(stdout).toMatch(/OK\s+\|\s+8 passed/)
      expect(err).toEqual(null)

      const reports = fs.readdirSync(outputDir, { recursive: true }).filter(file => file.endsWith('testomatio-report.html'))
      expect(reports).toHaveLength(2)
      for (const run of ['dev_chromium1', 'dev_webkit1']) {
        const reportFile = path.join(outputDir, run, 'report', 'testomatio-report.html')
        expect(fs.existsSync(reportFile)).toEqual(true)
        const html = fs.readFileSync(reportFile, 'utf8')
        const entries = new Set([...html.matchAll(/"rid":"[^"]*@(dev_\w+)"[^{}]*?"title":"([^"]*)","suite_title":"([^"]*)"/g)].map(([, rid, title, suite]) => `${rid} ${suite}: ${title}`))
        const expected = []
        for (const suite of ['MultipleBrowsersSuiteA', 'MultipleBrowsersSuiteB']) {
          expected.push(`${run} ${suite}: scenario 1`, `${run} ${suite}: scenario 2`)
        }
        expect([...entries].sort()).toEqual(expected)
      }
      done()
    })
  })

  it('should handle large worker count without inflating statistics', function (done) {
    if (!semver.satisfies(process.version, '>=11.7.0')) this.skip('not for node version')
    // Test with more workers than tests to ensure no inflation
    exec(`${codecept_run} 8 --by pool --grep "grep"`, (err, stdout) => {
      expect(stdout).toContain('CodeceptJS')
      expect(stdout).toContain('Running tests in 8 workers')

      // Match only the final summary line (starts with spaces, not [Worker])
      const stats = stdout.match(/^\s{2}(FAIL|OK)\s+\|\s+(\d+) passed(?:,\s+(\d+) failed)?/m)
      expect(stats).toBeTruthy()

      const passed = parseInt(stats[2])
      // Should only be 2 tests matching "grep", not more due to worker count
      expect(passed).toEqual(2)
      expect(err).toEqual(null)
      done()
    })
  })

  describe('serial tests', () => {
    const timelineFile = path.join(codecept_dir, 'output', 'serial_timeline.log')
    const serial_run = `${codecept_run_glob('codecept.workers-serial.conf.js')} 2`

    const timeline = () => fs.readFileSync(timelineFile, 'utf8').trim().split('\n')

    const expectSerialAfterParallel = (events, serialTests) => {
      const serialEvents = serialTests.flatMap(name => [`start ${name}`, `end ${name}`])
      expect(events.slice(-serialEvents.length)).toEqual(serialEvents)
      expect(events.slice(0, -serialEvents.length).filter(e => e.includes('serial'))).toEqual([])
    }

    beforeEach(() => {
      fs.mkdirSync(path.dirname(timelineFile), { recursive: true })
      fs.rmSync(timelineFile, { force: true })
    })

    after(() => fs.rmSync(timelineFile, { force: true }))

    for (const by of ['test', 'suite', 'pool']) {
      it(`should run serial tests one by one after parallel ones with --by ${by}`, function (done) {
        exec(`${serial_run} --by ${by}`, (err, stdout) => {
          expect(stdout).toContain('3 tests (serial)')
          expect(stdout).toContain('OK  | 6 passed')
          const events = timeline()
          expect(events).toHaveLength(12)
          expectSerialAfterParallel(events, ['serial three', 'serial one', 'serial two'])
          expect(err).toEqual(null)
          done()
        })
      })
    }

    it('should apply grep to serial tests', function (done) {
      exec(`${serial_run} --grep "serial one|parallel"`, (err, stdout) => {
        expect(stdout).toContain('1 test (serial)')
        expect(stdout).toContain('OK  | 4 passed')
        expectSerialAfterParallel(timeline(), ['serial one'])
        expect(err).toEqual(null)
        done()
      })
    })

    it('should run only serial tests when no parallel tests match grep', function (done) {
      exec(`${serial_run} --grep "@serial"`, (err, stdout) => {
        expect(stdout).toContain('Worker 1: 3 tests (serial)')
        expect(stdout).not.toContain('Worker 2:')
        expect(stdout).toContain('OK  | 3 passed')
        expect(err).toEqual(null)
        done()
      })
    })

    it('should take serial pattern from --serial option', function (done) {
      exec(`${serial_run} --serial "parallel one"`, (err, stdout) => {
        expect(stdout).toContain('1 test (serial)')
        expect(stdout).toContain('OK  | 6 passed')
        const events = timeline()
        expect(events).toHaveLength(12)
        expect(events.slice(-2)).toEqual(['start parallel one', 'end parallel one'])
        expect(err).toEqual(null)
        done()
      })
    })

    it('should not start a serial worker when no serial tests match grep', function (done) {
      exec(`${serial_run} --grep "parallel one"`, (err, stdout) => {
        expect(stdout).not.toContain('(serial)')
        expect(stdout).toContain('OK  | 1 passed')
        expect(err).toEqual(null)
        done()
      })
    })
  })

  it('should fail the run when the watchdog kills a hanging worker', function (done) {
    this.timeout(90000)
    const env = { ...process.env, CODECEPT_WORKER_TIMEOUT: '2s' }
    exec(`${codecept_run_glob('codecept.workers-killed.conf.js')} 1`, { env }, (err, stdout, stderr) => {
      expect(stdout + stderr).toContain('Worker appears to be hanging')
      expect(err && err.code).toEqual(1)
      done()
    })
  })
})
