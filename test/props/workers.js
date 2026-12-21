import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { syncBuiltinESMExports } from 'node:module'
import threads from 'node:worker_threads'
import * as fc from 'fast-check'
import sinon from 'sinon'
import Workers from '../../lib/workers.js'
import WorkerStorage from '../../lib/workerStorage.js'
import container from '../../lib/container.js'
import store from '../../lib/store.js'
import output from '../../lib/output.js'
import event from '../../lib/event.js'

const plan = fc.record({ delay: fc.nat(15), crash: fc.boolean(), messages: fc.nat(3) })

export const workers = [
  fc.record({
    parallel: fc.array(plan, { minLength: 1, maxLength: 5 }),
    serial: fc.array(plan, { maxLength: 2 }),
    stagger: fc.nat(10),
  }),
  async ({ parallel, serial, stagger }) => {
    const plans = [...parallel, ...serial]
    // Skip config discovery, exercise the real run, message and exit handlers.
    const run = Object.assign(Object.create(Workers.prototype), {
      codecept: { config: { workerInitializationDelay: stagger } },
      workers: plans.map((_, workerIndex) => ({ workerIndex, serial: workerIndex >= parallel.length, options: {}, tests: [] })),
      numberOfWorkers: plans.length,
      closedWorkers: 0,
      errors: [],
    })
    const sandbox = sinon.createSandbox()
    const clock = sandbox.useFakeTimers()
    const { exitCode } = process
    const { workerMode } = store
    const env = process.env.RUNS_WITH_WORKERS
    const received = plans.map(() => [])
    const trace = []
    run.on('message', ({ workerIndex, id }) => received[workerIndex].push(id))
    run.on(event.all.result, () => trace.push('result'))
    run.on('end', () => trace.push('end'))
    try {
      sandbox.stub(container, 'result').returns({ tests: [], failures: [] })
      sandbox.stub(WorkerStorage, 'addWorker')
      sandbox.stub(output, 'process')
      sandbox.stub(console, 'error')
      sandbox.stub(threads, 'Worker').callsFake((_, { workerData }) => {
        const index = workerData.workerIndex - 1
        if (index >= parallel.length) assert.equal(run.closedWorkers, index)
        const { delay, crash, messages } = plans[index]
        const worker = new EventEmitter()
        for (let id = 0; id < messages; id++) {
          setTimeout(() => worker.emit('message', { workerIndex: index, id }), Math.floor(delay * id / messages))
        }
        setTimeout(() => worker.emit('exit', Number(crash)), delay)
        return worker
      })
      syncBuiltinESMExports()
      const finished = run.run().then(() => trace.push('resolved'))
      await clock.tickAsync(200)
      assert.deepEqual(trace, ['result', 'end', 'resolved'])
      await finished
      assert.equal(run.closedWorkers, plans.length)
      assert.equal(run.listenerCount('end'), 1)
      assert.equal(run.isFailed(), plans.some(p => p.crash))
      assert.equal(process.exitCode, Number(run.isFailed()))
      assert.deepEqual(received, plans.map(p => Array.from({ length: p.messages }, (_, i) => i)))
      assert.equal(clock.countTimers(), 0)
    } finally {
      sandbox.restore()
      syncBuiltinESMExports()
      process.exitCode = exitCode
      store.workerMode = workerMode
      if (env === undefined) delete process.env.RUNS_WITH_WORKERS
      else process.env.RUNS_WITH_WORKERS = env
    }
  },
]
