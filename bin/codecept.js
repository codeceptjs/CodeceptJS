#!/usr/bin/env node
import { Command } from 'commander'
const program = new Command()
import Codecept from '../lib/codecept.js'
import output from '../lib/output.js'
const { print, error } = output
import { printError } from '../lib/command/utils.js'
import { resolveImportModulePath } from '../lib/utils.js'

const commandFlags = {
  ai: {
    flag: '--ai',
    description: 'enable AI assistant',
  },
  verbose: {
    flag: '--verbose',
    description: 'output internal logging information',
  },
  debug: {
    flag: '--debug',
    description: 'output additional information',
  },
  config: {
    flag: '-c, --config [file]',
    description: 'configuration file to be used',
  },
  profile: {
    flag: '--profile [value]',
    description: 'configuration profile to be used',
  },
  steps: {
    flag: '--steps',
    description: 'show step-by-step execution',
  },
}

const errorHandler =
  fn =>
  async (...args) => {
    try {
      await fn(...args)
    } catch (e) {
      printError(e)
      process.exitCode = 1
    }
  }

const dynamicImport = async modulePath => {
  const resolvedPath = resolveImportModulePath(modulePath)
  const module = await import(resolvedPath)
  return module.default || module
}

const commandHandler = modulePath =>
  errorHandler(async (...args) => {
    const handler = await dynamicImport(modulePath)
    return handler(...args)
  })

const commandHandlerWithProperty = (modulePath, property) =>
  errorHandler(async (...args) => {
    const module = await dynamicImport(modulePath)
    return module[property](...args)
  })

if (process.versions.node && process.versions.node.split('.') && process.versions.node.split('.')[0] < 12) {
  error('NodeJS >= 12 is required to run.')
  print()
  print('Please upgrade your NodeJS engine')
  print(`Current NodeJS version: ${process.version}`)
  process.exit(1)
}

program.usage('<command> [options]')
program.version(Codecept.version())

program
  .command('init [path]')
  .description('Creates dummy config in current dir or [path]')
  .option('-y, --yes', 'skip prompts and use defaults (Playwright + chromium, BASE_URL env for url)')
  .option('--agent <name>', 'set up an AI coding agent: claude, codex, cursor, opencode')
  .action(commandHandler('../lib/command/init.js'))

program
  .command('init:agent [agent]')
  .alias('init-agent')
  .description('Set up CodeceptJS MCP server and skills for a coding agent: claude, codex, cursor, opencode')
  .option('-y, --yes', 'skip prompts, requires [agent]')
  .action(commandHandler('../lib/command/initAgent.js'))

program
  .command('skills [name] [skill]')
  .description('List CodeceptJS skills for AI agents, show one by <name>, or "install [skill]" them')
  .option('-g, --global', 'install skills for all projects (user-level)')
  .option('-a, --agent <agents>', 'agents to install skills to, e.g. claude-code, codex, cursor')
  .option('-y, --yes', 'skip prompts while installing')
  .action(commandHandler('../lib/command/skills.js'))

program
  .command('check')
  .option(commandFlags.config.flag, commandFlags.config.description)
  .description('Checks configuration and environment before running tests')
  .option('-t, --timeout [ms]', 'timeout for checks in ms, 50000 by default')
  .action(commandHandler('../lib/command/check.js'))

program.command('migrate [path]').description('Migrate json config to js config in current dir or [path]').action(commandHandler('../lib/command/configMigrate.js'))

program
  .command('shell [path]')
  .alias('sh')
  .description('Interactive shell')
  .option(commandFlags.verbose.flag, commandFlags.verbose.description)
  .option(commandFlags.profile.flag, commandFlags.profile.description)
  .option(commandFlags.ai.flag, commandFlags.ai.description)
  .option(commandFlags.config.flag, commandFlags.config.description)
  .action(commandHandler('../lib/command/interactive.js'))

program
  .command('list [path]')
  .alias('l')
  .description('List all actions for I.')
  .option(commandFlags.config.flag, commandFlags.config.description)
  .option('--docs', 'show documentation for each action')
  .option('--action <name>', 'show docs for a single action (e.g. amOnPage or I.amOnPage)')
  .action(commandHandler('../lib/command/list.js'))

program
  .command('def [path]')
  .description('Generates TypeScript definitions for all I actions.')
  .option(commandFlags.config.flag, commandFlags.config.description)
  .option('-o, --output [folder]', 'target folder to paste definitions')
  .action(commandHandler('../lib/command/definitions.js'))

program
  .command('gherkin:init [path]')
  .alias('bdd:init')
  .description('Prepare CodeceptJS to run feature files.')
  .option(commandFlags.config.flag, commandFlags.config.description)
  .action(commandHandler('../lib/command/gherkin/init.js'))

program
  .command('gherkin:steps [path]')
  .alias('bdd:steps')
  .description('Prints all defined gherkin steps.')
  .option(commandFlags.config.flag, commandFlags.config.description)
  .action(commandHandler('../lib/command/gherkin/steps.js'))

program
  .command('gherkin:snippets [path]')
  .alias('bdd:snippets')
  .description('Generate step definitions from steps.')
  .option('--dry-run', "don't save snippets to file")
  .option(commandFlags.config.flag, commandFlags.config.description)
  .option('--feature [file]', 'feature files(s) to scan')
  .option('--path [file]', 'file in which to place the new snippets')
  .action(commandHandler('../lib/command/gherkin/snippets.js'))

program.command('generate:test [path]').alias('gt').description('Generates an empty test').action(commandHandlerWithProperty('../lib/command/generate.js', 'test'))

program.command('generate:pageobject [path]').alias('gpo').description('Generates an empty page object').action(commandHandlerWithProperty('../lib/command/generate.js', 'pageObject'))

program
  .command('generate:object [path]')
  .alias('go')
  .option('--type, -t [kind]', 'type of object to be created')
  .description('Generates an empty support object (page/step/fragment)')
  .action(commandHandlerWithProperty('../lib/command/generate.js', 'pageObject'))

program.command('generate:helper [path]').alias('gh').description('Generates a new helper').action(commandHandlerWithProperty('../lib/command/generate.js', 'helper'))

program.command('generate:heal [path]').alias('gr').description('Generates basic heal recipes').action(commandHandlerWithProperty('../lib/command/generate.js', 'heal'))

program.command('generate:properties [path]').description('Generates default properties for the properties plugin').action(commandHandlerWithProperty('../lib/command/generate.js', 'properties'))

program
  .command('generate:prompt <promptName> [path]')
  .alias('gp')
  .description('Generates AI prompt template (writeStep, healStep, generatePageObject)')
  .action(commandHandlerWithProperty('../lib/command/generate.js', 'prompt'))

program
  .command('run [test]')
  .description('Executes tests')

  // codecept-only options
  .option(commandFlags.ai.flag, commandFlags.ai.description)
  .option(commandFlags.steps.flag, commandFlags.steps.description)
  .option(commandFlags.debug.flag, commandFlags.debug.description)
  .option(commandFlags.verbose.flag, commandFlags.verbose.description)
  .option('-o, --override [value]', 'override current config options')
  .option(commandFlags.profile.flag, commandFlags.profile.description)
  .option(commandFlags.config.flag, commandFlags.config.description)
  .option('--features', 'run only *.feature files and skip tests')
  .option('--tests', 'run only JS test files and skip features')
  .option('--no-timeouts', 'disable all timeouts')
  .option('-p, --plugins <k=v,k2=v2,...>', 'enable plugins, comma-separated')
  .option('--shuffle', 'Shuffle the order in which test files run')
  .option('--shard <index/total>', 'run only a fraction of tests (e.g., --shard 1/4)')
  .option('--last-failed', 'run only tests that failed in the previous run')
  .option('-u, --update-snapshots', 'update visual and data snapshot baselines')

  // mocha options
  .option('--colors', 'force enabling of colors')
  .option('--no-colors', 'force disabling of colors')
  .option('-G, --growl', 'enable growl notification support')
  .option('-O, --reporter-options <k=v,k2=v2,...>', 'reporter-specific options')
  .option('-R, --reporter <name>', 'specify the reporter to use')
  .option('-S, --sort', 'sort test files')
  .option('-b, --bail', 'bail after first test failure')
  .option('--inspec', "enable node's debugger, synonym for node --debug")
  .option('-g, --grep <pattern>', 'only run tests matching <pattern>')
  .option('-f, --fgrep <string>', 'only run tests containing <string>')
  .option('-i, --invert', 'inverts --grep and --fgrep matches')
  .option('--full-trace', 'display the full stack trace')
  .option('--compilers <ext>:<module>,...', 'use the given module(s) to compile files')
  .option('--debug-brk', "enable node's debugger breaking on the first line")
  .option('--inline-diffs', 'display actual/expected differences inline within each string')
  .option('--no-exit', 'require a clean shutdown of the event loop: mocha will not call process.exit')
  .option('--recursive', 'include sub directories')
  .option('--trace', 'trace function calls')
  .option('--child <string>', 'option for child processes')
  .action(commandHandler('../lib/command/run.js'))

program
  .command('run-workers <workers> [selectedRuns...]')
  .description('Executes tests in workers')
  .option(commandFlags.config.flag, commandFlags.config.description)
  .option('-g, --grep <pattern>', 'only run tests matching <pattern>')
  .option('-i, --invert', 'inverts --grep matches')
  .option('--last-failed', 'run only tests that failed in the previous run')
  .option('-u, --update-snapshots', 'update visual and data snapshot baselines')
  .option('-o, --override [value]', 'override current config options')
  .option('--suites', 'parallel execution of suites not single tests')
  .option('--serial <pattern>', 'run tests matching <pattern> one by one after parallel workers finish')
  .option('--by <strategy>', 'test distribution strategy: "test" (pre-assign individual tests), "suite" (pre-assign test suites), or "pool" (dynamic distribution for optimal load balancing, recommended)')
  .option(commandFlags.debug.flag, commandFlags.debug.description)
  .option(commandFlags.verbose.flag, commandFlags.verbose.description)
  .option('--features', 'run only *.feature files and skip tests')
  .option('--tests', 'run only JS test files and skip features')
  .option(commandFlags.profile.flag, commandFlags.profile.description)
  .option(commandFlags.ai.flag, commandFlags.ai.description)
  .option('-p, --plugins <k=v,k2=v2,...>', 'enable plugins, comma-separated')
  .option('-O, --reporter-options <k=v,k2=v2,...>', 'reporter-specific options')
  .option('-R, --reporter <name>', 'specify the reporter to use')
  .action(commandHandler('../lib/command/run-workers.js'))

program
  .command('run-multiple [suites...]')
  .description('Executes tests multiple')
  .option(commandFlags.config.flag, commandFlags.config.description)
  .option(commandFlags.profile.flag, commandFlags.profile.description)
  .option('--all', 'run all suites')
  .option('--features', 'run only *.feature files and skip tests')
  .option('--tests', 'run only JS test files and skip features')
  .option(commandFlags.ai.flag, commandFlags.ai.description)
  .option('-g, --grep <pattern>', 'only run tests matching <pattern>')
  .option('-f, --fgrep <string>', 'only run tests containing <string>')
  .option('-i, --invert', 'inverts --grep and --fgrep matches')
  .option(commandFlags.steps.flag, commandFlags.steps.description)
  .option(commandFlags.verbose.flag, commandFlags.verbose.description)
  .option(commandFlags.debug.flag, commandFlags.debug.description)
  .option('-p, --plugins <k=v,k2=v2,...>', 'enable plugins, comma-separated')
  .option('-o, --override [value]', 'override current config options')
  .option('-O, --reporter-options <k=v,k2=v2,...>', 'reporter-specific options')
  .option('-R, --reporter <name>', 'specify the reporter to use')
  .option('--recursive', 'include sub directories')

  // mocha options
  .option('--colors', 'force enabling of colors')

  .action(commandHandler('../lib/command/run-multiple.js'))

program.command('info [path]').description('Print debugging information concerning the local environment').option('-c, --config', 'your config file path').action(commandHandler('../lib/command/info.js'))

program
  .command('dry-run [test]')
  .description('Prints step-by-step scenario for a test without actually running it')
  .option('-p, --plugins <k=v,k2=v2,...>', 'enable plugins, comma-separated')
  .option('--bootstrap', 'enable bootstrap & teardown scripts for dry-run')
  .option(commandFlags.config.flag, commandFlags.config.description)
  .option('--all', 'run all suites')
  .option('--features', 'run only *.feature files and skip tests')
  .option('--tests', 'run only JS test files and skip features')
  .option('-g, --grep <pattern>', 'only run tests matching <pattern>')
  .option('-f, --fgrep <string>', 'only run tests containing <string>')
  .option('-i, --invert', 'inverts --grep and --fgrep matches')
  .option(commandFlags.steps.flag, commandFlags.steps.description)
  .option(commandFlags.verbose.flag, commandFlags.verbose.description)
  .option(commandFlags.debug.flag, commandFlags.debug.description)
  .option('--no-ansi', 'disable colored / ANSI-styled output')
  .option('--numbers', 'prefix each step with a per-test index number')
  .action(commandHandler('../lib/command/dryRun.js'))

program
  .command('run-rerun [test]')
  .description('Executes tests in more than one test suite run')

  // codecept-only options
  .option(commandFlags.steps.flag, commandFlags.steps.description)
  .option(commandFlags.debug.flag, commandFlags.debug.description)
  .option(commandFlags.verbose.flag, commandFlags.verbose.description)
  .option('-o, --override [value]', 'override current config options')
  .option(commandFlags.profile.flag, commandFlags.profile.description)
  .option(commandFlags.config.flag, commandFlags.config.description)
  .option('--features', 'run only *.feature files and skip tests')
  .option('--tests', 'run only JS test files and skip features')
  .option('-p, --plugins <k=v,k2=v2,...>', 'enable plugins, comma-separated')

  // mocha options
  .option('--colors', 'force enabling of colors')
  .option('--no-colors', 'force disabling of colors')
  .option('-G, --growl', 'enable growl notification support')
  .option('-O, --reporter-options <k=v,k2=v2,...>', 'reporter-specific options')
  .option('-R, --reporter <name>', 'specify the reporter to use')
  .option('-S, --sort', 'sort test files')
  .option('-b, --bail', 'bail after first test failure')
  .option('--inspect', "enable node's debugger, synonym for node --debug")
  .option('-g, --grep <pattern>', 'only run tests matching <pattern>')
  .option('-f, --fgrep <string>', 'only run tests containing <string>')
  .option('-i, --invert', 'inverts --grep and --fgrep matches')
  .option('--full-trace', 'display the full stack trace')
  .option('--compilers <ext>:<module>,...', 'use the given module(s) to compile files')
  .option('--debug-brk', "enable node's debugger breaking on the first line")
  .option('--inline-diffs', 'display actual/expected differences inline within each string')
  .option('--no-exit', 'require a clean shutdown of the event loop: mocha will not call process.exit')
  .option('--recursive', 'include sub directories')
  .option('--trace', 'trace function calls')
  .option('--child <string>', 'option for child processes')

  .action(async (...args) => {
    const runRerun = await dynamicImport('../lib/command/run-rerun.js')
    return runRerun(...args)
  })

program.on('command:*', cmd => {
  console.log(`\nUnknown command ${cmd}\n`)
  program.outputHelp()
})

if (process.argv.length <= 2) {
  program.outputHelp()
  print()
  print('Working with AI agents?')
  print('  codeceptjs skills                    list CodeceptJS skills, show one with: codeceptjs skills <name>')
  print('  codeceptjs skills install [--global] install skills to this project or for all projects')
  print('  codeceptjs init:agent                register MCP server (npx codeceptjs-mcp) to run and debug tests from an agent')
} else {
  program.parse(process.argv)
}
