import { expect } from 'chai'
import { exec } from 'child_process'
import { codecept_dir, codecept_run } from './consts.js'

const run = grep =>
  new Promise(resolve => {
    const startedAt = Date.now()
    exec(`${codecept_run} --steps --config ${codecept_dir}/configs/browser_request/codecept.conf.js --grep "${grep}"`, (err, stdout) => {
      resolve({ code: err ? err.code : 0, stdout, sec: (Date.now() - startedAt) / 1000 })
    })
  })

describe('CodeceptJS background checks of requests', function () {
  this.timeout(20000)

  it('should pass and run the next steps when a check passes', async () => {
    const { code, stdout } = await run('passing check in background')
    expect(stdout).to.include('executed after a passing check')
    expect(stdout).to.include('1 passed')
    expect(code).to.equal(0)
  })

  it('should exit as soon as checks are finished or dropped', async () => {
    const passed = await run('long check does not hold the process')
    expect(passed.stdout).to.include('1 passed')
    expect(passed.code).to.equal(0)
    expect(passed.sec).to.be.below(10)

    const failed = await run('failed test drops a long check')
    expect(failed.stdout).to.include('expected request /api/absent to be sent within 0.1 sec')
    expect(failed.stdout).to.not.include('expected request /api/missing')
    expect(failed.code).to.equal(1)
    expect(failed.sec).to.be.below(10)
  })

  it('should fail the test before its next step', async () => {
    const { code, stdout } = await run('failed check before the next step')
    expect(stdout).to.include('expected request POST /api/settings to be sent within 0.3 sec')
    expect(stdout).to.match(/I\.seeRequest\("POST", "\/api\/settings"\) at .*browser_request_test\.js:27/)
    expect(stdout).to.include('POST http://localhost/api/other 200')
    expect(stdout).to.not.include('executed after a failed check')
    expect(stdout).to.include('0 passed, 1 failed')
    expect(code).to.equal(1)
  })

  it('should fail the test at its end', async () => {
    const { code, stdout } = await run('at the end')
    expect(stdout).to.include('expected response POST /api/settings with status 200 to be received within 0.3 sec')
    expect(stdout).to.include('POST http://localhost/api/settings 500')
    expect(stdout).to.include('expected request /api/settings not to be sent within 1 sec')
    expect(stdout).to.include('0 passed, 2 failed')
    expect(code).to.equal(1)
  })

  it('should fail the test when a failure is caught by tryTo', async () => {
    const { code, stdout } = await run('failed check inside tryTo')
    expect(stdout).to.include('expected request /api/settings to be sent within 0.05 sec')
    expect(stdout).to.not.include('executed')
    expect(code).to.equal(1)
  })

  it('should respect throws and retries of a scenario', async () => {
    const { code, stdout } = await run('expected failure of a check|retried check')
    expect(stdout).to.include('2 passed')
    expect(stdout).to.not.include('failed')
    expect(code).to.equal(0)
  })

  it('should not block steps after await', async () => {
    const { code, stdout } = await run('steps after await')
    expect(stdout).to.match(/executed first[^]*executed second[^]*executed third/)
    expect(stdout).to.include('1 passed')
    expect(code).to.equal(0)
  })

  it('should not block steps after tryTo, hopeThat, retryTo and within', async () => {
    const { code, stdout } = await run('checks inside effects')
    expect(stdout).to.include('executed at the end')
    expect(stdout).to.include('1 passed')
    expect(code).to.equal(0)
  })

  it('should fail the test when a check is the last step of tryTo, hopeThat, retryTo and within', async () => {
    const { code, stdout } = await run('failed check as the last step')
    expect(stdout.match(/expected request \/api\/settings to be sent within 0\.05 sec/g)).to.have.length(4)
    expect(stdout).to.include('0 passed, 4 failed')
    expect(code).to.equal(1)
  })

  it('should not lose a check when tryTo fails', async () => {
    const { code, stdout } = await run('check before failed tryTo')
    expect(stdout).to.include('expected request /api/settings to be sent within 0.3 sec')
    expect(code).to.equal(1)
  })

  for (const [hook, path] of [
    ['After', 'after'],
    ['BeforeSuite', 'before-suite'],
    ['AfterSuite', 'after-suite'],
  ]) {
    it(`should fail ${hook}`, async () => {
      const { code, stdout } = await run(`check in ${hook}:`)
      expect(stdout).to.include(`expected request /api/${path} to be sent within 0.3 sec`)
      expect(code).to.equal(1)
    })
  }
})
