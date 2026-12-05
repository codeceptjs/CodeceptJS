import { expect } from 'chai'
import sinon from 'sinon'
import { PassThrough } from 'stream'
import { Worker } from 'worker_threads'
import { stripVTControlCharacters as stripAnsi } from 'util'
import pause, { setPauseHandler, setPauseStreams, pauseNow } from '../../lib/pause.js'
import recorder from '../../lib/recorder.js'
import container from '../../lib/container.js'
import actor from '../../lib/actor.js'
import output from '../../lib/output.js'
import AssertionFailedError from '../../lib/assert/error.js'
import event from '../../lib/event.js'
import store from '../../lib/store.js'
import { initCodeceptGlobals } from '../../lib/globals.js'

const settles = (promise, ms = 2000) =>
  Promise.race([
    promise,
    new Promise((_, reject) => {
      const t = setTimeout(() => reject(new Error(`did not settle within ${ms}ms`)), ms)
      t.unref?.()
    }),
  ])

describe('pause external handler hook', () => {
  afterEach(() => {
    setPauseHandler(null)
  })

  it('setPauseHandler is exported and callable', () => {
    expect(typeof setPauseHandler).to.equal('function')
    expect(() => setPauseHandler(() => Promise.resolve())).to.not.throw()
    expect(() => setPauseHandler(null)).to.not.throw()
  })

  it('handler receives registered variables and returns a Promise', async () => {
    let received = null
    const handler = arg => {
      received = arg
      return Promise.resolve()
    }
    setPauseHandler(handler)
    // Drive the handler directly to verify the contract
    const p = handler({ registeredVariables: { foo: 1 } })
    expect(p).to.be.a('promise')
    await p
    expect(received).to.deep.equal({ registeredVariables: { foo: 1 } })
  })
})

describe('pause listener lifecycle', () => {
  beforeEach(() => {
    store.dryRun = false
    setPauseHandler(null)
    recorder.reset()
    recorder.stop()
  })

  afterEach(() => {
    setPauseHandler(null)
    event.dispatcher.emit(event.test.finished)
    recorder.reset()
  })

  it('keeps exactly one listener no matter how many pause() calls', () => {
    const baseStep = event.dispatcher.listenerCount(event.step.after)
    const baseFin = event.dispatcher.listenerCount(event.test.finished)
    pause()
    pause()
    pause()
    expect(event.dispatcher.listenerCount(event.step.after)).to.equal(baseStep + 1)
    expect(event.dispatcher.listenerCount(event.test.finished)).to.equal(baseFin + 1)
  })

  it('removes both pause listeners when the test finishes', () => {
    const baseStep = event.dispatcher.listenerCount(event.step.after)
    const baseFin = event.dispatcher.listenerCount(event.test.finished)
    pause()
    expect(event.dispatcher.listenerCount(event.step.after)).to.equal(baseStep + 1)
    event.dispatcher.emit(event.test.finished)
    expect(event.dispatcher.listenerCount(event.step.after)).to.equal(baseStep)
    expect(event.dispatcher.listenerCount(event.test.finished)).to.equal(baseFin)
  })

  it('does not restore the pause session when none is open on test.finished', async () => {
    pause()
    recorder.start()
    const restoreSpy = sinon.spy(recorder.session, 'restore')
    event.dispatcher.emit(event.test.finished)
    event.dispatcher.emit(event.test.finished)
    const pauseRestores = restoreSpy.getCalls().filter(c => c.args[0] === 'pause').length
    restoreSpy.restore()
    expect(pauseRestores, 'no pause restore when nothing is open').to.equal(0)
    expect(recorder.getCurrentSessionId()).to.equal(null)
    await settles(recorder.promise())
  })

  it('pauseNow drives the external handler and restores the session', async () => {
    let received = null
    setPauseHandler(arg => {
      received = arg
      return Promise.resolve()
    })
    recorder.start()
    pauseNow({ foo: 1 })
    await settles(recorder.promise())
    expect(received).to.deep.equal({ registeredVariables: { foo: 1 } })
    expect(recorder.getCurrentSessionId()).to.equal(null)
  })
})

describe('global pause() queue ordering (issue #5652)', () => {
  let savedPause
  let savedNoGlobals

  beforeEach(async () => {
    savedPause = global.pause
    savedNoGlobals = store.noGlobals
    store.dryRun = false
    setPauseHandler(() => Promise.resolve())
    recorder.reset()
    recorder.stop()
    await initCodeceptGlobals(process.cwd(), { output: 'output', noGlobals: true }, { support() {}, share() {} })
  })

  afterEach(() => {
    setPauseHandler(null)
    event.dispatcher.emit(event.test.finished)
    recorder.reset()
    global.pause = savedPause
    store.noGlobals = savedNoGlobals
  })

  it('global.pause is a synchronous function, not an async wrapper', () => {
    expect(global.pause).to.equal(pause)
    expect(global.pause.constructor.name).to.equal('Function')
  })

  it('queues the pause step between the steps surrounding it in the test body', () => {
    // Mirrors a scenario body that runs synchronously to build the recorder queue:
    //   I.amOnPage(...); pause(); I.see(...);
    // The pause step must land *before* `see`, not after the rest of the body.
    recorder.start()
    recorder.add('amOnPage', () => {})
    global.pause()
    recorder.add('see', () => {})

    const order = recorder.scheduled().split('\n')
    const amOnPageIdx = order.indexOf('amOnPage')
    const pauseIdx = order.indexOf('Start new session')
    const seeIdx = order.indexOf('see')

    expect(pauseIdx, 'pause step must be queued synchronously').to.be.greaterThan(-1)
    expect(pauseIdx, 'pause must be queued after the preceding step').to.be.greaterThan(amOnPageIdx)
    expect(pauseIdx, 'pause must be queued before the following step').to.be.lessThan(seeIdx)
  })
})

describe('pause interactive shell', function () {
  this.timeout(10000)

  let input
  let screen
  let printed
  let calls
  let I
  let printStub
  let logStub
  let releaseStep

  const text = () => printed.join('\n') + '\n' + screen.join('')
  const prompts = () => screen.join('').split(' I.').length - 1

  const waitFor = (check, what, ms = 3000) =>
    new Promise((resolve, reject) => {
      const started = Date.now()
      const poll = () => {
        if (check()) return resolve()
        if (Date.now() - started > ms) return reject(new Error(`timed out waiting for ${what}\n--- output ---\n${text()}`))
        setTimeout(poll, 10)
      }
      poll()
    })

  const waitForPrompt = n => waitFor(() => prompts() >= n, `prompt #${n}`)
  const waitForText = str => waitFor(() => text().includes(str), JSON.stringify(str))

  const runTest = body => {
    recorder.start()
    store.currentTest = { title: 'pause shell test' }
    body()
    return recorder.promise()
  }

  before(async () => {
    const helper = {
      replStep: name => {
        calls.push(name)
      },
      seeReplText: t => {
        calls.push(`see ${t}`)
        if (t !== 'Hello') {
          throw new AssertionFailedError({ subject: 'web page', needle: t }, 'expected {{subject}} to include "{{needle}}"')
        }
      },
      replWaitForever: () =>
        new Promise(resolve => {
          releaseStep = resolve
        }),
    }
    await container.clear({ ReplHelper: helper }, {})
    store.actor = null
    actor({}, container)
    await container.started()
    I = container.support('I')
  })

  beforeEach(() => {
    calls = []
    printed = []
    screen = []
    store.dryRun = false
    setPauseHandler(null)
    recorder.reset()
    recorder.stop()
    input = new PassThrough()
    const out = new PassThrough()
    out.on('data', d => screen.push(d.toString()))
    setPauseStreams({ input, output: out })
    printStub = sinon.stub(output, 'print').callsFake((...args) => printed.push(stripAnsi(args.join(' '))))
    logStub = sinon.stub(console, 'log').callsFake((...args) => printed.push(stripAnsi(args.join(' '))))
  })

  afterEach(() => {
    if (releaseStep) releaseStep()
    releaseStep = null
    printStub.restore()
    logStub.restore()
    event.dispatcher.emit(event.test.finished)
    setPauseStreams({})
    input.destroy()
    store.currentTest = null
    store.onPause = false
    recorder.reset()
  })

  it('resumes the test when input reaches EOF', async () => {
    const done = runTest(() => {
      pause()
      I.replStep('after')
    })
    await waitForPrompt(1)
    input.end()
    await settles(done)
    expect(calls).to.deep.equal(['after'])
    expect(store.onPause).to.equal(false)
    expect(recorder.getCurrentSessionId()).to.equal(null)
  })

  it('resumes the test on Ctrl+C at the prompt', async () => {
    const done = runTest(() => {
      pause()
      I.replStep('after')
    })
    await waitForPrompt(1)
    input.write('\x03')
    await settles(done)
    expect(calls).to.deep.equal(['after'])
  })

  it('resumes the test on Ctrl+D at the prompt', async () => {
    const done = runTest(() => {
      pause()
      I.replStep('after')
    })
    await waitForPrompt(1)
    input.write('\x04')
    await settles(done)
    expect(calls).to.deep.equal(['after'])
  })

  it('handles two Enter presses arriving in one chunk', async () => {
    const done = runTest(() => {
      pause()
      I.replStep('one')
      I.replStep('two')
      I.replStep('three')
    })
    await waitForPrompt(1)
    input.write('\n\n')
    await waitFor(() => calls.length >= 2, 'two steps to run')
    await waitForPrompt(2)
    expect(calls).to.deep.equal(['one', 'two'])
    input.write('exit\n')
    await settles(done)
    expect(calls).to.deep.equal(['one', 'two', 'three'])
  })

  it('runs pasted lines one after another in order', async () => {
    const done = runTest(() => {
      pause()
      I.replStep('after')
    })
    await waitForPrompt(1)
    input.write("replStep('a')\nreplStep('b')\n=> 42\nexit\n")
    await settles(done)
    expect(calls).to.deep.equal(['a', 'b', 'after'])
    expect(text()).to.include('42')
  })

  it('exposes registered variables to => commands, also after an Enter step', async () => {
    const done = runTest(() => {
      pause({ user: 'bob' })
      I.replStep('one')
      I.replStep('two')
    })
    await waitForPrompt(1)
    input.write('=> user\n')
    await waitForText('bob')
    expect(text()).to.not.include('is not defined')
    printed.length = 0
    input.write('\n')
    await waitForPrompt(3)
    input.write('=> user + "!"\n')
    await waitForText('bob!')
    input.write('exit\n')
    await settles(done)
    expect(calls).to.deep.equal(['one', 'two'])
  })

  it('does not hang on a variable name that is not an identifier', async () => {
    const done = runTest(() => {
      pause({ 'my-var': 1, ok: 2 })
      I.replStep('after')
    })
    await waitForPrompt(1)
    input.write('=> ok + 40\n')
    await waitForText('42')
    input.write('exit\n')
    await settles(done)
    expect(calls).to.deep.equal(['after'])
  })

  it('abandons a never-resolving command on Ctrl+C and prompts again', async () => {
    const done = runTest(() => {
      pause()
      I.replStep('after')
    })
    await waitForPrompt(1)
    input.write('=> new Promise(() => {})\n')
    await new Promise(r => setTimeout(r, 100))
    input.write('\x03')
    await waitForPrompt(2)
    input.write('exit\n')
    await settles(done)
    expect(calls).to.deep.equal(['after'])
  })

  it('abandons a never-resolving step on Ctrl+C and prompts again', async () => {
    const done = runTest(() => {
      pause()
      I.replStep('after')
    })
    await waitForPrompt(1)
    input.write('replWaitForever()\n')
    await new Promise(r => setTimeout(r, 100))
    input.write('\x03')
    await waitForPrompt(2)
    input.write("replStep('next')\n")
    await waitForPrompt(3)
    input.write('exit\n')
    await settles(done)
    expect(calls).to.deep.equal(['next', 'after'])
  })

  it('reports a failed assertion with its message and without OK', async () => {
    const done = runTest(() => {
      pause()
      I.replStep('after')
    })
    await waitForPrompt(1)
    input.write("seeReplText('Nope')\n")
    await waitForPrompt(2)
    expect(text()).to.include('expected web page to include "Nope"')
    expect(printed.some(l => l.includes(' OK '))).to.equal(false)
    expect(printed.some(l => /ERROR\s*$|FAIL\s*$/.test(l.trim()))).to.equal(false)
    input.write("seeReplText('Hello')\n")
    await waitForPrompt(3)
    expect(printed.some(l => l.includes(' OK '))).to.equal(true)
    input.write('exit\n')
    await settles(done)
    expect(calls).to.deep.equal(['see Nope', 'see Hello', 'after'])
  })

  it('reports a syntax error without OK', async () => {
    const done = runTest(() => {
      pause()
      I.replStep('after')
    })
    await waitForPrompt(1)
    input.write("seeReplText('Hello\n")
    await waitForPrompt(2)
    expect(printed.some(l => l.includes(' OK '))).to.equal(false)
    expect(printed.some(l => l.includes('ERROR'))).to.equal(true)
    input.write('exit\n')
    await settles(done)
  })

  it('keeps $res between commands and supports await', async () => {
    const done = runTest(() => {
      pause()
      I.replStep('after')
    })
    await waitForPrompt(1)
    input.write('=> 20 + 1\n')
    await waitForPrompt(2)
    input.write('=> $res * 2\n')
    await waitForText('42')
    input.write('=> await Promise.resolve("awaited")\n')
    await waitForText('awaited')
    input.write('exit\n')
    await settles(done)
  })

  it('accepts "exit " with trailing space', async () => {
    const done = runTest(() => {
      pause()
      I.replStep('after')
    })
    await waitForPrompt(1)
    input.write('exit \n')
    await settles(done)
    expect(calls).to.deep.equal(['after'])
  })

  it('accepts "quit"', async () => {
    const done = runTest(() => {
      pause()
      I.replStep('after')
    })
    await waitForPrompt(1)
    input.write('quit\n')
    await settles(done)
    expect(calls).to.deep.equal(['after'])
  })

  it('still resumes with "exit" piped in', async () => {
    const done = runTest(() => {
      pause()
      I.replStep('after')
    })
    await waitForPrompt(1)
    input.end('exit\n')
    await settles(done)
    expect(calls).to.deep.equal(['after'])
  })
})

describe('pause when running tests in workers', function () {
  this.timeout(10000)

  afterEach(() => {
    store.workerMode = false
    recorder.reset()
  })

  it('does not start a session in the main thread of a workers run', () => {
    const printStub = sinon.stub(output, 'print')
    try {
      store.dryRun = false
      store.workerMode = true
      recorder.start()
      pause()
      pauseNow()
    } finally {
      printStub.restore()
    }
    expect(recorder.scheduled()).to.not.include('Start new session')
    expect(recorder.scheduled()).to.not.include('Triggered pause')
  })

  it('does not start a session off the main thread', async () => {
    const pauseUrl = new URL('../../lib/pause.js', import.meta.url).href
    const recorderUrl = new URL('../../lib/recorder.js', import.meta.url).href
    const outputUrl = new URL('../../lib/output.js', import.meta.url).href
    const code = `
      import { parentPort } from 'worker_threads'
      const { default: pause, pauseNow } = await import(${JSON.stringify(pauseUrl)})
      const { default: recorder } = await import(${JSON.stringify(recorderUrl)})
      const { default: output } = await import(${JSON.stringify(outputUrl)})
      const printed = []
      output.print = (...args) => printed.push(args.join(' '))
      recorder.start()
      pause()
      pauseNow()
      parentPort.postMessage({ scheduled: recorder.scheduled(), printed })
    `
    const worker = new Worker(code, { eval: true, type: 'module', stdin: true })
    try {
      const msg = await settles(
        new Promise((resolve, reject) => {
          worker.once('message', resolve)
          worker.once('error', reject)
        }),
        5000,
      )
      expect(msg.scheduled).to.not.include('Start new session')
      expect(msg.scheduled).to.not.include('Triggered pause')
      expect(msg.printed.join('\n')).to.match(/pause/i)
    } finally {
      await worker.terminate()
    }
  })
})
