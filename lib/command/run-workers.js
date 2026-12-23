import { tryOrDefault } from '../utils.js'
import output from '../output.js'
import store from '../store.js'
import event from '../event.js'
import Workers from '../workers.js'
import Codecept from '../codecept.js'
import Config from '../config.js'
import { getMachineInfo } from './info.js'
import { getConfig, getTestRoot, createOutputDir, hasLastFailedTests } from './utils.js'

const VALID_STRATEGIES = ['test', 'suite', 'pool']

function resolveSplitStrategy(options) {
  const strategy = options.by || (options.suites ? 'suite' : 'test')
  if (!VALID_STRATEGIES.includes(strategy)) {
    throw new Error(`Invalid --by strategy: ${strategy}. Valid options are: ${VALID_STRATEGIES.join(', ')}`)
  }
  return strategy
}

function printTestDistribution(workerObjects, by) {
  if (by === 'pool') {
    output.print(`Using test root "${store.codeceptDir}"`)
  }
  output.print()
  output.print('Test distribution:')
  workerObjects.forEach((worker, index) => {
    const testCount = worker.tests.length
    output.print(`  Worker ${index + 1}: ${testCount} test${testCount !== 1 ? 's' : ''}${worker.serial ? ' (serial)' : ''}`)
  })
  output.print()
}

function attachOutputListeners(workers) {
  workers.on(event.test.failed, test => output.test.failed(test))
  workers.on(event.test.passed, test => output.test.passed(test))
  workers.on(event.test.skipped, test => output.test.skipped(test))
  workers.on(event.all.result, () => workers.printResults())
}

export default async function runWorkers(workerCount, selectedRuns, options = {}) {
  process.env.profile = options.profile

  const { parent, ...runOptions } = options
  const { config: testConfig, override = '' } = runOptions
  const overrideConfigs = tryOrDefault(() => JSON.parse(override), {})
  const by = resolveSplitStrategy(runOptions)

  if (runOptions.lastFailed) {
    await getConfig(testConfig)
    const outputDir = createOutputDir(Config.append(overrideConfigs), getTestRoot(testConfig))
    if (!(await hasLastFailedTests(outputDir))) return
  }

  const numberOfWorkers = parseInt(workerCount, 10)
  if (!Number.isInteger(numberOfWorkers) || numberOfWorkers < 1) {
    throw new Error(`Invalid worker count: ${workerCount}. Must be a positive integer.`)
  }

  output.print(`CodeceptJS v${Codecept.version()} ${output.standWithUkraine()}`)
  output.print(`Running tests in ${output.styles.bold(numberOfWorkers)} workers...`)
  if (runOptions.verbose || runOptions.debug) store.debugMode = true
  store.hasWorkers = true
  store.workerMode = true
  process.env.RUNS_WITH_WORKERS = 'true'

  const workers = new Workers(numberOfWorkers, {
    by,
    testConfig,
    options: runOptions,
    selectedRuns,
  })
  workers.overrideConfig(overrideConfigs)

  await workers.bootstrapAll()
  printTestDistribution(workers.getWorkers(), by)
  attachOutputListeners(workers)

  try {
    if (runOptions.verbose) {
      await getMachineInfo()
    }
    await workers.run()
  } catch (err) {
    output.error(err)
    process.exitCode = 1
  } finally {
    await workers.teardownAll()
    process.env.RUNS_WITH_WORKERS = 'false'
  }
}
