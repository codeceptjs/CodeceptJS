import assert from 'node:assert/strict'
import { PassThrough } from 'node:stream'
import { setImmediate as turn } from 'node:timers/promises'
import * as fc from 'fast-check'
import sinon from 'sinon'
import pause, { pauseNow, setPauseHandler, setPauseStreams } from '../../lib/pause.js'
import history from '../../lib/history.js'
import output from '../../lib/output.js'
import event from '../../lib/event.js'
import recorder from '../../lib/recorder.js'
import store from '../../lib/store.js'

const finish = () => event.dispatcher.emit(event.test.finished, {})
const counts = () => [event.step.after, event.test.finished].map(name => event.dispatcher.listenerCount(name))

export const pauseDriver = [
  fc.record({ now: fc.boolean(), outcome: fc.constantFrom('resolve', 'reject', 'throw'), earlyFinish: fc.boolean() }),
  async ({ now, outcome, earlyFinish }) => {
    const baseline = counts()
    const pending = Promise.withResolvers()
    const error = new Error('driver')
    recorder.session.start('parent')
    setPauseHandler(() => {
      if (outcome === 'throw') throw error
      return pending.promise
    })
    try {
      if (now) pauseNow()
      else pause()
      const result = recorder.promise().then(() => null, err => err)
      await turn()
      if (earlyFinish && outcome !== 'throw') {
        finish()
        await turn()
        assert.equal(await Promise.race([result, 'still pending']), null)
        recorder.session.start('next')
      }
      if (outcome === 'reject') pending.reject(error)
      else pending.resolve()
      const failure = await result
      if (failure) await assert.rejects(recorder.promise(), err => err === error)
      if (!earlyFinish || outcome === 'throw') assert.equal(failure, outcome === 'resolve' ? null : error)
      assert.equal(store.onPause, false)
      assert.equal(recorder.getCurrentSessionId(), earlyFinish && outcome !== 'throw' ? 'next' : 'parent')
      finish()
      assert.deepEqual(counts(), baseline)
    } finally {
      finish()
      setPauseHandler(null)
    }
  },
]

function runPauseCommand(command, input, pending) {
  switch (command) {
    case 'interrupt':
      return input.write('\x03')
    case 'reject':
      return pending.reject(new Error('command'))
    case 'resolve':
      return pending.resolve()
  }
}

export const interrupt = [
  fc.record({
    commands: fc.array(fc.constantFrom('resolve', 'reject', 'interrupt'), { minLength: 1, maxLength: 6 }),
    exit: fc.constantFrom('exit', 'quit', 'resume', 'finish', 'interrupt'),
  }),
  async ({ commands, exit }) => {
    const baseline = counts()
    const input = new PassThrough()
    const screen = new PassThrough()
    const sandbox = sinon.createSandbox()
    const deferred = commands.map(() => Promise.withResolvers())
    let started = 0
    try {
      sandbox.stub(output, 'print')
      sandbox.stub(history, 'push')
      sandbox.stub(history, 'save')
      sandbox.stub(history, 'load')
      setPauseStreams({ input, output: screen })
      recorder.session.start('parent')
      pause({ work: () => deferred[started++].promise })
      const done = recorder.promise()
      await turn()
      for (const [i, command] of commands.entries()) {
        input.write('=> work()\n')
        await turn()
        assert.equal(started, i + 1)
        runPauseCommand(command, input, deferred[i])
        await turn()
        assert.equal(store.onPause, true)
      }
      if (exit === 'finish') finish()
      else input.write(exit === 'interrupt' ? '\x03' : exit + '\n')
      await done
      finish()
      for (const task of deferred) task.reject(new Error('late'))
      await turn()
      assert.equal(store.onPause, false)
      assert.equal(recorder.getCurrentSessionId(), 'parent')
      assert.deepEqual(counts(), baseline)
      assert.equal(await recorder.add('control', () => 42), 42)
    } finally {
      for (const task of deferred) task.resolve()
      finish()
      input.destroy()
      screen.destroy()
      setPauseStreams()
      sandbox.restore()
    }
  },
]
