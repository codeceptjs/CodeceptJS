import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { setImmediate as turn } from 'node:timers/promises'
import * as fc from 'fast-check'
import event from '../../lib/event.js'
import recorder from '../../lib/recorder.js'
import { loadGherkinStepsAsync } from '../../lib/container.js'
import store from '../../lib/store.js'
import pause, { setPauseHandler } from '../../lib/pause.js'
import parse from '../../lib/mocha/gherkin.js'
import { Given, When, Then, clearSteps, getSteps, matchStep } from '../../lib/mocha/bdd.js'

function isolated(check) {
  return async input => {
    const dispatcher = event.dispatcher
    const previous = getSteps()
    event.dispatcher = new EventEmitter()
    clearSteps()
    try {
      await check(input)
    } finally {
      setPauseHandler(null)
      clearSteps()
      Object.assign(getSteps(), previous)
      event.dispatcher = dispatcher
    }
  }
}

async function execute(test) {
  recorder.start()
  const calls = []
  const done = Promise.withResolvers()
  test.fn(error => {
    calls.push(error)
    done.resolve()
  })
  await done.promise
  await turn()
  assert.equal(calls.length, 1)
  assert.equal(event.dispatcher.listenerCount(event.step.before), 0)
  return calls[0]
}

export const outlineExecution = [
  fc.array(fc.constantFrom('alice', '<role>', '$&', '東京', 'a b', '$1'), { minLength: 1, maxLength: 5 }),
  isolated(async names => {
    const trace = []
    await Given(/^user (.*) and (.*)$/, (a, b, table) => trace.push([a, b, table.rows[0].cells[0].value]))
    await Then('details', doc => trace.push(doc.content))
    const examples = names.map((name, i) => `    Examples:\n      | user | role |\n      | ${name} | ${i} |`).join('\n')
    const suite = parse(
      'Feature: sample\n  Scenario Outline: login <user>\n    Given user <user> and <role>\n      | <user>:<user> |\n    Then details\n      """\n      <user>/<role>\n      """\n' + examples + '\n',
      'outline.feature',
    )
    for (const test of suite.tests) assert.equal(await execute(test), undefined)
    assert.deepEqual(
      trace,
      names.flatMap((name, i) => [[name, String(i), name + ':' + name], name + '/' + i]),
    )
  }),
]

export const bddPause = [
  fc.record({ reject: fc.boolean(), failAfter: fc.boolean() }),
  isolated(async ({ reject, failAfter }) => {
    const trace = []
    const gate = Promise.withResolvers()
    const error = new Error('driver')
    const after = new Error('after')
    setPauseHandler(() => gate.promise)
    await Given('pause', () => pause())
    await When('continue', () => {
      if (failAfter) throw after
    })
    await Then('end', () => trace.push('end'))
    for (const phase of ['started', 'finished']) event.dispatcher.on(event.bddStep[phase], step => trace.push(phase + ' ' + step.title))
    const [test] = parse('Feature: pause\n  Scenario: flow\n    Given pause\n    When continue\n    Then end\n', 'pause.feature').tests
    const running = execute(test)
    await turn()
    try {
      assert.equal(store.onPause, true)
      assert.deepEqual(trace, ['started pause'])
      if (reject) gate.reject(error)
      else gate.resolve()
      assert.equal(await running, reject ? error : failAfter ? after : undefined)
      const expected = ['started pause']
      expected.push('finished pause')
      if (!reject) expected.push('started continue', 'finished continue')
      if (!reject && !failAfter) expected.push('started end', 'end', 'finished end')
      assert.deepEqual(trace, expected)
      assert.equal(store.onPause, false)
      assert.equal(recorder.getCurrentSessionId(), reject || failAfter ? 'teardown' : null)
    } finally {
      gate.resolve()
      event.dispatcher.emit(event.test.finished, {})
    }
  }),
]

async function brokenDefinitions() {
  global.Before(() => {})
  await global.Given('partial', () => {})
  throw new Error('load failed')
}

async function runLoadingCommand(command, index, expected) {
  switch (command) {
    case 'clear':
      clearSteps()
      expected.clear()
      return
    case 'fail':
      await assert.rejects(loadGherkinStepsAsync([brokenDefinitions]), /load failed/)
      return
    default: {
      const pattern = command + ' {int}'
      const fn = value => [index, value]
      await loadGherkinStepsAsync([() => global[command](pattern, fn)])
      expected.set(pattern, index)
    }
  }
}

function checkDefinitions(expected, index) {
  assert.equal(event.dispatcher.listenerCount(event.test.started), 0)
  assert.deepEqual(Object.keys(getSteps()), [...expected.keys()])
  for (const [name, id] of expected) {
    const match = matchStep(name.replace('{int}', String(index)))
    assert.deepEqual(match(...match.params), [id, index])
  }
}

export const stepLoading = [
  fc.array(fc.constantFrom('Given', 'When', 'Then', 'And', 'clear', 'fail'), { minLength: 1, maxLength: 8 }),
  isolated(async commands => {
    const original = store.noGlobals
    const before = Object.getOwnPropertyDescriptor(global, 'Before')
    const names = ['Before', 'After', 'Given', 'When', 'Then', 'And', 'Fail', 'DefineParameterType', 'GherkinBefore', 'GherkinAfter']
    const expected = new Map()
    store.noGlobals = true
    global.Before = () => {}
    const baseline = names.map(key => Object.getOwnPropertyDescriptor(global, key))
    try {
      for (const [i, command] of commands.entries()) {
        await runLoadingCommand(command, i, expected)
        checkDefinitions(expected, i)
        assert.deepEqual(names.map(key => Object.getOwnPropertyDescriptor(global, key)), baseline)
      }
    } finally {
      if (before) Object.defineProperty(global, 'Before', before)
      else delete global.Before
      store.noGlobals = original
    }
  }),
]
