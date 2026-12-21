import colors from 'chalk'
import readline from 'readline'
import ora from 'ora-classic'
import debugModule from 'debug'
import { isMainThread } from 'worker_threads'
const debug = debugModule('codeceptjs:pause')
import container from './container.js'
import history from './history.js'
import store from './store.js'
import aiAssistant from './ai.js'
import recorder from './recorder.js'
import event from './event.js'
import output from './output.js'
import { methodsOfObject, searchWithFusejs } from './utils.js'

const AsyncFunction = (async () => {}).constructor
const EXIT_COMMANDS = ['exit', 'quit', 'resume']
const INTERRUPTED = Symbol('interrupted')

let rl
let nextStep
let finish
let next
let registeredVariables = {}
let externalHandler = null
let pauseSessionOpen = false
let streams = {}
let $res
let busy = false
let pendingLines = []
let inputEnded = false
let interruptCommand = null
let workerWarningShown = false

const errorText = err => err?.cliMessage?.() || err?.message || String(err)

function onStepAfter() {
  recorder.add('Start next pause session', () => {
    if (!store.currentTest) return
    if (!next) return
    return pauseSession()
  })
}

function onTestFinished() {
  closeSession()
  event.dispatcher.removeListener(event.step.after, onStepAfter)
  event.dispatcher.removeListener(event.test.finished, onTestFinished)
}

function registerPauseListeners() {
  event.dispatcher.removeListener(event.step.after, onStepAfter)
  event.dispatcher.removeListener(event.test.finished, onTestFinished)
  event.dispatcher.on(event.step.after, onStepAfter)
  event.dispatcher.on(event.test.finished, onTestFinished)
}

function canPause() {
  if (store.dryRun) return false
  if (isMainThread && !store.workerMode) return true
  if (!workerWarningShown) {
    workerWarningShown = true
    output.print(colors.yellow(' pause() is ignored when running tests in workers, run tests without workers to use the interactive shell'))
  }
  return false
}

/**
 * Pauses test execution and starts interactive shell
 * @param {Object<string, *>} [passedObject]
 */
const pause = function (passedObject = {}) {
  if (!canPause()) return

  next = false
  registerPauseListeners()

  recorder.add('Start new session', () => pauseSession(passedObject))
}

function validVariableNames(vars) {
  return Object.keys(vars).filter(name => {
    if (['I', 'locate', '$res'].includes(name)) return false
    try {
      new Function(name, '')
      return true
    } catch {
      return false
    }
  })
}

function pauseSession(passedObject) {
  if (passedObject) registeredVariables = passedObject
  recorder.session.start('pause')
  pauseSessionOpen = true

  if (externalHandler) {
    store.onPause = true
    // Test completion can close the pause before its driver settles.
    // A late driver must never restore a newer recorder session.
    const handler = externalHandler
    const closed = Promise.withResolvers()
    finish = closed.resolve
    const driver = Promise.resolve().then(() => handler({ registeredVariables }))
    return Promise.race([driver, closed.promise]).finally(() => {
      if (finish !== closed.resolve) return
      closeSession()
      // The caller observes the original queue. The restored chain mirrors
      // its rejection and may have no consumer until the next step.
      recorder.promise().catch(() => {})
    })
  }

  if (!next) {
    const names = Object.keys(registeredVariables)
    const usable = validVariableNames(registeredVariables)
    let vars = usable.join(', ')
    if (vars) vars = `(vars: ${vars})`

    output.print(colors.yellow(' Interactive shell started'))
    output.print(colors.yellow(' Use JavaScript syntax to try steps in action'))
    output.print(colors.yellow(` - Press ${colors.bold('ENTER')} to run the next step`))
    output.print(colors.yellow(` - Press ${colors.bold('TAB')} twice to see all available commands`))
    output.print(colors.yellow(` - Type ${colors.bold('exit')} + Enter to exit the interactive shell`))
    output.print(colors.yellow(` - Prefix ${colors.bold('=>')} to run js commands ${colors.bold(vars)}`))

    const skipped = names.filter(name => !usable.includes(name))
    if (skipped.length) {
      output.print(colors.yellow(` - Variables not available, not valid identifiers: ${skipped.join(', ')}`))
    }

    if (aiAssistant.isEnabled) {
      output.print(colors.blue(` ${colors.bold('AI is enabled! (experimental)')} Write what you want and make AI run it`))
      output.print(colors.blue(' Please note, only HTML fragments with interactive elements are sent to AI provider'))
      output.print(colors.blue(' Ideas: ask it to fill forms for you or to click'))
    }
  }

  if (!rl) openInput()

  store.onPause = true
  return new Promise(resolve => {
    finish = resolve
    return askForStep()
  })
}

function openInput() {
  inputEnded = false
  pendingLines = []
  busy = false
  const session = readline.createInterface({
    input: streams.input || process.stdin,
    output: streams.output || process.stdout,
    terminal: true,
    completer,
    history: history.load(),
    historySize: 50,
  })
  rl = session
  session.on('line', line => {
    if (session !== rl) return
    if (busy || !finish) {
      pendingLines.push(line)
      return
    }
    parseInput(line)
  })
  session.on('SIGINT', () => {
    if (session !== rl) return
    onInterrupt()
  })
  session.on('close', () => {
    if (session !== rl) return
    inputEnded = true
    if (busy || pendingLines.length) return
    next = false
    closeSession()
  })
}

function onInterrupt() {
  if (busy) {
    if (interruptCommand) interruptCommand()
    return
  }
  if (rl.line) {
    rl.write(null, { ctrl: true, name: 'e' })
    rl.write(null, { ctrl: true, name: 'u' })
    return
  }
  next = false
  closeSession()
}

function closeSession({ keepInput = false } = {}) {
  const resolveFinish = finish
  const resolveStep = nextStep
  finish = null
  nextStep = null
  busy = false
  interruptCommand = null
  store.onPause = false

  if (pauseSessionOpen) {
    pauseSessionOpen = false
    recorder.session.restore('pause')
  }

  if (rl && (!keepInput || inputEnded)) {
    const session = rl
    rl = null
    if (inputEnded) next = false
    pendingLines = []
    if (!next) output.print('Exiting interactive shell....')
    try {
      session.close()
    } catch (err) {
      debug(err)
    }
    if (!externalHandler) history.save()
  } else if (rl) {
    rl.pause()
  }

  if (typeof resolveFinish === 'function') resolveFinish()
  if (typeof resolveStep === 'function') resolveStep()
}

function compileCommand(code, names) {
  try {
    return new AsyncFunction('I', 'locate', '$res', ...names, `return (\n${code}\n)`)
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err
    return new AsyncFunction('I', 'locate', '$res', ...names, code)
  }
}

function runCommand(code) {
  const names = validVariableNames(registeredVariables)
  const fn = compileCommand(code, names)
  return fn(container.support('I'), global.locate, $res, ...names.map(name => registeredVariables[name]))
}

async function parseInput(line) {
  busy = true
  next = false

  let cmd = line.trim()
  if (cmd === '') {
    next = true
    return closeSession({ keepInput: true })
  }
  if (EXIT_COMMANDS.includes(cmd)) {
    return closeSession()
  }

  const resolvePrevious = nextStep
  nextStep = null
  recorder.session.start('pause')

  let executeCommand = Promise.resolve()
  let isCustomCommand = false
  let isAiCommand = false
  let failed = false
  let reported = false
  let pushed = false

  const report = (label, err) => {
    failed = true
    if (reported) return
    reported = true
    debug(err?.stack || err)
    if (isAiCommand) return
    output.print(output.styles.error(label), errorText(err))
  }

  if (cmd.startsWith('=>')) {
    isCustomCommand = true
    cmd = cmd.substring(2).trim()
  } else if (aiAssistant.isEnabled && !cmd.match(/^\w+\(/) && cmd.includes(' ')) {
    const currentOutputLevel = output.level()
    output.level(0)
    const res = container.support('I').grabSource()
    isAiCommand = true
    executeCommand = executeCommand.then(async () => {
      try {
        const html = await res
        await aiAssistant.setHtmlContext(html)
      } catch (err) {
        output.print(output.styles.error(' ERROR '), "Can't get HTML context", err.stack)
        return
      } finally {
        output.level(currentOutputLevel)
      }

      const spinner = ora('Processing AI request...').start()
      cmd = await aiAssistant.writeSteps(cmd)
      spinner.stop()
      output.print('')
      output.print(colors.blue(aiAssistant.getResponse()))
      output.print('')
      return cmd
    })
  } else {
    cmd = `I.${cmd}`
  }

  executeCommand = executeCommand
    .then(() => {
      debug('Command:', cmd)
      if (!cmd) return
      return runCommand(cmd)
    })
    .catch(err => report(' ERROR ', err))

  const interrupted = new Promise(resolve => {
    interruptCommand = () => resolve(INTERRUPTED)
  })
  const val = await Promise.race([executeCommand, interrupted])
  interruptCommand = null

  if (!finish) return

  if (val === INTERRUPTED) {
    reported = true
    output.print(colors.yellow(' Command interrupted'))
    recorder.session.start('pause')
  } else if (!failed) {
    if (isCustomCommand) {
      if (val !== undefined) output.print('Result', '$res=', val)
      $res = val
    }

    if (cmd?.startsWith('I.see') || cmd?.startsWith('I.dontSee')) {
      output.print(output.styles.success('  OK  '), cmd)
    }
    if (cmd?.startsWith('I.grab')) {
      try {
        output.print(output.styles.debug(JSON.stringify(val, null, 2)))
      } catch (err) {
        output.print(output.styles.error(' ERROR '), 'Failed to stringify result:', err.message)
        output.print(output.styles.error(' RAW VALUE '), String(val))
      }
    }

    history.push(cmd)
    pushed = true
  }

  recorder.session.catch(err => {
    if (pushed) history.pop()
    pushed = false
    report(' FAIL ', err)
  })
  recorder.add('ask for next step', askForStep)
  if (typeof resolvePrevious === 'function') resolvePrevious()
}

function askForStep() {
  return new Promise(resolve => {
    nextStep = resolve
    busy = false
    if (!rl || !finish) return resolve()
    if (pendingLines.length) {
      busy = true
      setImmediate(() => {
        if (!finish) return
        parseInput(pendingLines.shift())
      })
      return
    }
    if (inputEnded) {
      next = false
      setImmediate(() => closeSession())
      return
    }
    rl.setPrompt(' I.', 3)
    rl.resume()
    rl.prompt([false])
  })
}

function completer(line) {
  const I = container.support('I')
  const completions = methodsOfObject(I)
  if (!line) {
    return [completions, line]
  }

  const searchResults = searchWithFusejs(completions, line, {
    threshold: 0.3,
    distance: 100,
    minMatchCharLength: 1,
  })
  const hits = searchResults.map(result => result.item)

  return [hits, line]
}

function registerVariable(name, value) {
  registeredVariables[name] = value
}

/**
 * Hook for external pause drivers (e.g. the MCP server). When set, pauseSession
 * delegates to the handler instead of opening a readline REPL. The handler
 * receives `{ registeredVariables }` and returns a Promise that resolves when
 * the driver decides to continue (resume) or step.
 */
function setPauseHandler(handler) {
  externalHandler = handler
}

function setPauseStreams({ input, output } = {}) {
  streams = { input, output }
}

/**
 * Trigger a one-shot pause from outside the test (e.g. the MCP server,
 * pausing the test at a specific step index without modifying the test).
 * Schedules pauseSession through the recorder so it slots between steps.
 */
function pauseNow(passedObject = {}) {
  if (!canPause()) return
  registerPauseListeners()
  recorder.add('Triggered pause', () => pauseSession(passedObject))
}

export default pause
export { registerVariable, setPauseHandler, setPauseStreams, pauseNow }
