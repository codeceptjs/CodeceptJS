// For Node version >=10.5.0, have to use experimental flag
import { tryOrDefault } from '../utils.js'
import output from '../output.js'
import store from '../store.js'
import event from '../event.js'
import Workers from '../workers.js'
import Codecept from '../codecept.js'
import Config from '../config.js'
import { getMachineInfo } from './info.js'
import { getConfig, getTestRoot, createOutputDir, hasLastFailedTests } from './utils.js'

export default async function (workerCount, selectedRuns, options) {
  process.env.profile = options.profile

  const { config: testConfig, override = '' } = options
  const overrideConfigs = tryOrDefault(() => JSON.parse(override), {})

  // Determine test split strategy
  let by = 'test' // default
  if (options.by) {
    // Explicit --by option takes precedence
    by = options.by
  } else if (options.suites) {
    // Legacy --suites option
    by = 'suite'
  }

  // Validate the by option
  const validStrategies = ['test', 'suite', 'pool']
  if (!validStrategies.includes(by)) {
    throw new Error(`Invalid --by strategy: ${by}. Valid options are: ${validStrategies.join(', ')}`)
  }
  delete options.parent
  const config = {
    by,
    testConfig,
    options,
    selectedRuns,
  }

  if (options.lastFailed) {
    await getConfig(testConfig)
    const outputDir = createOutputDir(Config.append(overrideConfigs), getTestRoot(testConfig))
    if (!(await hasLastFailedTests(outputDir))) return
  }

  const numberOfWorkers = parseInt(workerCount, 10)

  output.print(`CodeceptJS v${Codecept.version()} ${output.standWithUkraine()}`)
  output.print(`Running tests in ${output.styles.bold(numberOfWorkers)} workers...`)
  if (options.verbose || options.debug) store.debugMode = true
  store.hasWorkers = true
  store.workerMode = true
  process.env.RUNS_WITH_WORKERS = 'true'

  const workers = new Workers(numberOfWorkers, config)
  workers.overrideConfig(overrideConfigs)
  
  // Show test distribution after workers are initialized
  await workers.bootstrapAll()
  
  const workerObjects = workers.getWorkers()
  if (by === 'pool' && !options.reporter && !overrideConfigs?.mocha?.reporter && !workers.codecept.config.mocha?.reporter) {
    output.print(`Using test root "${store.codeceptDir}"`)
  }
  output.print()
  output.print('Test distribution:')
  workerObjects.forEach((worker, index) => {
    const testCount = worker.tests.length
    output.print(`  Worker ${index + 1}: ${testCount} test${testCount !== 1 ? 's' : ''}${worker.serial ? ' (serial)' : ''}`)
  })
  output.print()

  workers.on(event.test.failed, test => {
    output.test.failed(test)
  })

  workers.on(event.test.passed, test => {
    output.test.passed(test)
  })

  workers.on(event.test.skipped, test => {
    output.test.skipped(test)
  })

  workers.on(event.all.result, result => {
    workers.printResults()
  })

  try {
    if (options.verbose) {
      await getMachineInfo()
    }
    await workers.run()
  } catch (err) {
    output.error(err)
    process.exitCode = 1
  } finally {
    await workers.teardownAll()
  }
}
