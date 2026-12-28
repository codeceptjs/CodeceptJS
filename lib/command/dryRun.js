import chalk from 'chalk'
import { getConfig, getTestRoot } from './utils.js'
import Config from '../config.js'
import Codecept from '../codecept.js'
import output from '../output.js'
import event from '../event.js'
import store from '../store.js'
import Container from '../container.js'
import loadTests from '../mocha/loadTests.js'

export default async function (test, options) {
  if (options.ansi === false) chalk.level = 0
  store.dryRun = true
  const configFile = options.config
  let codecept

  const testRoot = getTestRoot(configFile)
  let config = await getConfig(configFile)
  if (options.override) {
    config = Config.append(JSON.parse(options.override))
  }

  if (config.plugins) {
    // Disable plugins that block (interactive) or perform external I/O (AI/network).
    // Leave the rest enabled so they can register support objects (e.g. auth registers
    // `login`); helper calls inside those support fns are already no-op'd by HelperStep
    // when store.dryRun is true.
    const disableInDryRun = new Set(['pause', 'pauseOnFail', 'analyze', 'aiTrace', 'pageInfo', 'heal'])
    for (const plugin in config.plugins) {
      if (disableInDryRun.has(plugin)) {
        config.plugins[plugin].enabled = false
      }
    }
  }

  try {
    codecept = new Codecept(config, options)
    await codecept.init(testRoot)

    if (options.bootstrap) await codecept.bootstrap()

    if (!options.steps && !options.verbose && !options.debug) {
      codecept.loadTests(test)
      await printTests(codecept.testFiles)
      return
    }

    codecept.loadTests()
    if (options.numbers) numberSteps()
    event.dispatcher.on(event.all.result, printFooter)
    await codecept.run(test)
  } catch (err) {
    console.error(err)
    process.exit(1)
  }
}

function numberSteps() {
  let stepIndex = 0
  event.dispatcher.on(event.test.before, () => {
    stepIndex = 0
  })
  event.dispatcher.prependListener(event.step.before, step => {
    stepIndex++
    step.prefix = `${stepIndex}. ${step.prefix || ''}`
  })
}

async function printTests(files) {
  const { default: figures } = await import('figures')
  const { default: colors } = await import('chalk')

  output.print(output.styles.debug(`Tests from ${store.codeceptDir}:`))
  output.print()

  const mocha = Container.mocha()
  mocha.files = files
  await loadTests(mocha)

  let numOfTests = 0
  let numOfSuites = 0
  let outputString = ''
  const { grep, invert } = mocha.options

  for (const suite of mocha.suite.suites) {
    // the same filter as in a real run
    const tests = grep ? suite.tests.filter(test => grep.test(test.fullTitle()) !== Boolean(invert)) : suite.tests
    if (grep && !tests.length) continue

    outputString += `${colors.white.bold(suite.title)} -- ${output.styles.log(suite.file || '')}\n`
    numOfSuites++

    for (const test of tests) {
      numOfTests++
      outputString += `  ${output.styles.scenario(figures.checkboxOff)} ${test.title}\n`
    }
  }

  output.print(outputString)
  output.print('')
  output.success(`  Total: ${numOfSuites} suites | ${numOfTests} tests  `)
  printFooter()
  process.exit(0)
}

function printFooter() {
  output.print()
  output.print('--- DRY MODE: No tests were executed ---')
}
