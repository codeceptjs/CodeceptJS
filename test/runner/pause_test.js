import { expect } from 'expect'
import path from 'path'
import { spawn } from 'child_process'
import { runner, codecept_dir } from './consts.js'

const config = path.join(codecept_dir, 'configs/pause/codecept.conf.js')

function runCodecept(args, { env = {}, input, timeout = 20000 } = {}) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [runner, ...args, '--config', config], {
      env: { ...process.env, ...env },
      stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'],
    })
    let stdout = ''
    let timedOut = false
    child.stdout.on('data', d => (stdout += d))
    child.stderr.on('data', d => (stdout += d))
    if (input !== undefined) child.stdin.end(input)
    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGKILL')
    }, timeout)
    child.on('close', code => {
      clearTimeout(timer)
      resolve({ code, stdout, timedOut })
    })
  })
}

describe('pause() in CLI runs', function () {
  this.timeout(40000)

  it('resumes the test when stdin is not interactive and reaches EOF', async () => {
    const { code, stdout, timedOut } = await runCodecept(['run', '--grep', '@pause'])
    expect(timedOut).toBe(false)
    expect(stdout).toContain('Interactive shell started')
    expect(stdout).toContain('step done: after')
    expect(stdout).toContain('1 passed')
    expect(code).toBe(0)
  })

  it('runs commands piped into the shell, then exits', async () => {
    const { code, stdout, timedOut } = await runCodecept(['run', '--grep', '@pause'], { input: "doStep('typed')\nexit\n" })
    expect(timedOut).toBe(false)
    expect(stdout).toContain('step done: typed')
    expect(stdout).toContain('step done: after')
    expect(code).toBe(0)
  })

  it('does not open the shell inside workers when the pause plugin is enabled in config', async () => {
    const { code, stdout, timedOut } = await runCodecept(['run-workers', '2', '--grep', '@fail'], { env: { PAUSE_PLUGIN: 'true' } })
    expect(timedOut).toBe(false)
    expect(stdout).not.toContain('Interactive shell started')
    expect(stdout).toContain('1 passed')
    expect(stdout).toContain('1 failed')
    expect(code).toBe(1)
  })

  it('does not open the shell inside workers when the pause plugin is enabled from CLI', async () => {
    const { code, stdout, timedOut } = await runCodecept(['run-workers', '2', '--grep', '@fail', '-p', 'pause:on=test'])
    expect(timedOut).toBe(false)
    expect(stdout).not.toContain('Interactive shell started')
    expect(stdout).toContain('1 passed')
    expect(stdout).toContain('1 failed')
    expect(code).toBe(1)
  })
})
