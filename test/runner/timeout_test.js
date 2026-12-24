import * as chai from 'chai';
chai.should();
import { expect } from 'expect';
import { exec } from 'child_process';
import path from 'path';
import { codecept_dir, codecept_run } from './consts.js';
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const debug_this_test = false

const config_run_config = (config, grep, verbose = false) => `${codecept_run} ${verbose || debug_this_test ? '--verbose' : ''} --config ${codecept_dir}/configs/timeouts/${config} ${grep ? `--grep "${grep}"` : ''}`

describe('CodeceptJS Timeouts', function () {
  this.timeout(10000)

  // some times messages are different
  this.retries(2)

  it('should stop test when timeout exceeded', done => {
    exec(config_run_config('codecept.conf.cjs', 'timed out'), (err, stdout) => {
      debug_this_test && console.log(stdout)
      expect(stdout).toContain('Timeout 2s exceeded (with Before hook)')
      // The second scenario can show either format depending on which timeout triggers first
      expect(stdout.includes('Timeout 1s exceeded (with Before hook)') || stdout.includes('timed out after 1s')).toBeTruthy()
      expect(err).toBeTruthy()
      done()
    })
  })

  it('should take --no-timeouts option', done => {
    exec(`${config_run_config('codecept.conf.cjs', 'timed out')} --no-timeouts`, (err, stdout) => {
      debug_this_test && console.log(stdout)
      expect(stdout).toContain('Timeouts were disabled')
      expect(stdout).not.toContain('Timeout 2s exceeded (with Before hook)')
      expect(stdout).not.toContain('Timeout 1s exceeded (with Before hook)')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should ignore timeouts if no timeout', done => {
    exec(config_run_config('codecept.conf.cjs', 'no timeout test'), (err, stdout) => {
      debug_this_test && console.log(stdout)
      expect(stdout).not.toContain('TimeoutError')
      expect(stdout).not.toContain('was interrupted on')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should use global timeouts if timeout is set', done => {
    this.retries(3)
    exec(config_run_config('codecept.timeout.conf.cjs', 'no timeout test'), (err, stdout) => {
      debug_this_test && console.log(stdout)
      expect(stdout).toContain('Timeout 0.1')
      expect(err).toBeTruthy()
      done()
    })
  })

  it('should prefer step timeout', done => {
    exec(config_run_config('codecept.conf.cjs', 'timeout step', true), (err, stdout) => {
      debug_this_test && console.log(stdout)
      expect(stdout).toContain('was interrupted on timeout 200ms')
      expect(err).toBeTruthy()
      done()
    })
  })

  it('should keep timeout with steps', done => {
    exec(config_run_config('codecept.timeout.conf.cjs', 'timeout step', true), (err, stdout) => {
      debug_this_test && console.log(stdout)
      expect(stdout).toContain('was interrupted on timeout 100ms')
      expect(err).toBeTruthy()
      done()
    })
  })

  it('should override timeout config from global object', done => {
    exec(config_run_config('codecept.timeout.obj.conf.cjs', '#first', false), (err, stdout) => {
      debug_this_test && console.log(stdout)
      expect(stdout).toContain('Timeout 0.3s exceeded (with Before hook)')
      expect(err).toBeTruthy()
      done()
    })
  })

  it('should override timeout config from global object but respect local value', done => {
    exec(config_run_config('codecept.timeout.obj.conf.cjs', '#second'), (err, stdout) => {
      debug_this_test && console.log(stdout)
      expect(stdout).not.toContain('Timeout 0.3s exceeded (with Before hook)')
      expect(stdout).toContain('Timeout 0.5s exceeded (with Before hook)')
      expect(err).toBeTruthy()
      done()
    })
  })

  it('should respect grep when overriding config from global config', done => {
    exec(config_run_config('codecept.timeout.obj.conf.cjs', '#fourth'), (err, stdout) => {
      debug_this_test && console.log(stdout)
      expect(stdout).not.toContain('Timeout 0.3s exceeded (with Before hook)')
      expect(stdout).toContain('Timeout 1s exceeded (with Before hook)')
      expect(err).toBeTruthy()
      done()
    })
  })

  it('should enforce global timeout even with BeforeSuite', done => {
    exec(config_run_config('codecept.beforeSuiteTimeout.conf.cjs', 'enforce global timeout with BeforeSuite', true), (err, stdout) => {
      debug_this_test && console.log(stdout)
      expect(stdout).toContain('Timeout 2s exceeded')
      expect(stdout).toContain('TestTimeoutError')
      expect(err).toBeTruthy()
      done()
    })
  })

  it('should not count the time of a test against its After hook', done => {
    exec(config_run_config('codecept.conf.cjs', 'Timeout with After hook'), (err, stdout) => {
      debug_this_test && console.log(stdout)
      expect(stdout).toContain('✖ exceeds its timeout')
      expect(stdout).toContain('✔ uses most of its timeout')
      expect(stdout).toContain('✔ runs after a timed out test')
      expect(stdout).toContain('2 passed, 1 failed')
      expect(stdout).not.toContain('"after each" hook')
      expect(err).toBeTruthy()
      done()
    })
  })

  it('should stop an After hook that exceeds the timeout', done => {
    exec(config_run_config('codecept.conf.cjs', 'Timeout of After hook'), (err, stdout) => {
      debug_this_test && console.log(stdout)
      expect(stdout).toContain('"after each" hook: After for "has a hanging hook"')
      expect(stdout).toContain('Timeout 0.5s exceeded')
      expect(err).toBeTruthy()
      done()
    })
  })
})
