import { expect } from 'expect'
import path from 'path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { codecept_dir } from './consts.js'

const serverPath = path.join(process.cwd(), 'bin/mcp-server.js')
const projectDir = path.join(codecept_dir, 'configs/pause')

describe('MCP server: pause, run_code and recovery', function () {
  this.timeout(60000)

  let client
  let transport
  let closed

  const call = async (name, args = {}, timeout = 20000) => {
    const res = await client.callTool({ name, arguments: args }, undefined, { timeout })
    const text = res.content?.[0]?.text
    let json
    try {
      json = JSON.parse(text)
    } catch {
      json = { text }
    }
    return { ...json, isError: !!res.isError }
  }

  beforeEach(async () => {
    closed = false
    transport = new StdioClientTransport({
      command: process.execPath,
      args: [serverPath],
      cwd: projectDir,
      env: { ...process.env, CODECEPTJS_CONFIG: path.join(projectDir, 'codecept.conf.js'), CODECEPTJS_PROJECT_DIR: projectDir },
      stderr: 'pipe',
    })
    client = new Client({ name: 'pause-test', version: '1.0.0' }, { capabilities: {} })
    await client.connect(transport)
    transport.onclose = () => {
      closed = true
    }
  })

  afterEach(async () => {
    const pid = transport.pid
    try {
      await Promise.race([client.close(), new Promise(r => setTimeout(r, 3000))])
    } catch {}
    try {
      if (pid) process.kill(pid, 'SIGKILL')
    } catch {}
  })

  it('a failing run_code step while paused does not fail the paused test', async () => {
    const paused = await call('run_test', { test: 'pause_test.js', grep: '@pause' })
    expect(paused.status).toBe('paused')

    const failed = await call('run_code', { code: "await I.seeThing('nope')", saveArtifacts: false })
    expect(failed.status).toBe('failed')

    const caught = await call('run_code', { code: "try { await I.seeThing('nope') } catch (e) {} return 'caught'", saveArtifacts: false })
    expect(caught.returnValue).toBe('caught')

    const done = await call('continue', { timeout: 15000 })
    expect(done.status).toBe('completed')
    expect(done.reporterJson.stats).toEqual({ tests: 1, passes: 1, failures: 0 })
  })

  it('a step left running by a run_code timeout does not fail the paused test', async () => {
    const paused = await call('run_test', { test: 'pause_test.js', grep: '@pause' })
    expect(paused.status).toBe('paused')
    const res = await call('run_code', { code: 'await I.failAfterMs(800)', timeout: 200, saveArtifacts: false })
    expect(res.status).toBe('failed')
    await new Promise(r => setTimeout(r, 1200))
    const done = await call('continue', { timeout: 15000 })
    expect(done.status).toBe('completed')
    expect(done.reporterJson.stats).toEqual({ tests: 1, passes: 1, failures: 0 })
  })

  it('reports the assertion text of a failed run_code step', async () => {
    const res = await call('run_code', { code: "await I.seeThing('nope')", saveArtifacts: false })
    expect(res.status).toBe('failed')
    expect(res.error).toContain('expected page to include "nope"')
  })

  it('exposes the variables passed to pause() in run_code', async () => {
    const paused = await call('run_test', { test: 'pause_test.js', grep: '@pause' })
    expect(paused.status).toBe('paused')
    const res = await call('run_code', { code: 'return user', saveArtifacts: false })
    expect(res.status).toBe('success')
    expect(res.returnValue).toBe('bob')
    const done = await call('continue', { timeout: 15000 })
    expect(done.status).toBe('completed')
  })

  it('accepts run_test again after continue timed out', async () => {
    const paused = await call('run_test', { test: 'pause_test.js', grep: '@slow' })
    expect(paused.status).toBe('paused')
    const timedOut = await call('continue', { timeout: 300 })
    expect(JSON.stringify(timedOut)).toContain('Timeout')

    const next = await call('run_test', { test: 'pause_test.js', grep: 'passing test', timeout: 15000 })
    expect(next.isError).toBe(false)
    expect(next.status).toBe('completed')
    expect(next.reporterJson.stats.passes).toBe(1)
  })

  it('survives unhandled rejections and uncaught exceptions from run_code', async () => {
    await call('run_code', { code: "void Promise.reject(new Error('unhandled'))", saveArtifacts: false })
    await call('run_code', { code: "setTimeout(() => { throw new Error('uncaught') }, 50)", saveArtifacts: false })
    await new Promise(r => setTimeout(r, 500))
    expect(closed).toBe(false)
    const res = await call('run_code', { code: 'return 42', saveArtifacts: false })
    expect(res.returnValue).toBe('42')
  })

  it('handles a run_code rejection with null', async () => {
    const res = await call('run_code', { code: 'return Promise.reject(null)', saveArtifacts: false })
    expect(res.status).toBe('failed')
    expect(res.error).toBeTruthy()
  })

  it('answers cancel before anything was started', async () => {
    const res = await call('cancel')
    expect(res.isError).toBe(false)
    expect(res.status).toBe('No run in progress')
  })
})
