import assert from 'node:assert/strict'
import * as fc from 'fast-check'
import Mocha, { Suite } from 'mocha'
import { EventEmitter } from 'node:events'
import event from '../../lib/event.js'
import enhanceRetries from '../../lib/listener/retryEnhancer.js'
import DataTable from '../../lib/data/table.js'
import { distinguishExamples } from '../../lib/data/examples.js'
import addDataContext from '../../lib/data/context.js'
import makeUI from '../../lib/mocha/ui.js'
import { getInjectedArguments } from '../../lib/mocha/inject.js'
import parseFeature from '../../lib/mocha/gherkin.js'
import { cloneTest, serializeTest, testToFileName } from '../../lib/mocha/test.js'
import { genTestId } from '../../lib/utils.js'
import { secret } from '../../lib/secret.js'
import container from '../../lib/container.js'
import registerResults from '../../lib/listener/result.js'
import sinon from 'sinon'
import Result from '../../lib/result.js'
import store from '../../lib/store.js'

function discover(...args) {
  return distinguishExamples(registerRows(...args))
}

function registerRows(rows, name = 'login', mode = 'all') {
  const root = new Suite('')
  const context = {}
  const previous = store.scenarioOnly
  try {
    makeUI(root)
    root.emit('pre-require', context, 'example.js', new Mocha())
    context.Feature('accounts')
    const data = mode === 'skip' ? context.xData(rows) : context.Data(rows)
    const scenarios = mode === 'only' ? data.only : data
    scenarios.Scenario(name, () => {})
    return root.suites[0].tests
  } finally {
    store.scenarioOnly = previous
  }
}

function checkIdentity(tests, reload, count) {
  assert.equal(tests.length, count)
  const ids = tests.map(t => t.uid)
  assert.equal(new Set(ids).size, count)
  assert.equal(new Set(tests.map(t => t.fullTitle())).size, count)
  assert.deepEqual(
    reload.map(t => t.uid),
    ids,
  )
  const result = new Result()
  for (const test of tests.toReversed()) {
    assert.equal(test.uid, genTestId(test))
    const copy = cloneTest(test)
    assert.equal(copy.uid, test.uid)
    assert.equal(copy.fullTitle(), test.fullTitle())
    assert.deepEqual(copy.example, test.example)
    copy.state = 'failed'
    result.addTest(copy)
  }
  const retry = tests[0].clone()
  const dispatcher = event.dispatcher
  try {
    event.dispatcher = new EventEmitter()
    enhanceRetries()
    event.dispatcher.emit(event.test.before, retry)
  } finally {
    event.dispatcher = dispatcher
  }
  assert.equal(retry.uid, tests[0].uid)
  assert.equal(testToFileName(retry), testToFileName(tests[0]))
  retry.state = 'passed'
  result.addTest(retry)
  assert.equal(result.tests.length, count)
  assert.deepEqual(
    result.tests.filter(t => t.state === 'passed').map(t => t.uid),
    [ids[0]],
  )
}

const row = fc.record({
  skip: fc.boolean(),
  data: fc.constantFrom({}, { role: undefined }, { role: null }, { role: NaN }, { email: 'sam@example.com' }, null, 'same', 0, false, '', undefined),
})

export const dataIdentity = [
  fc.record({ rows: fc.array(row, { minLength: 2, maxLength: 10 }), mode: fc.constantFrom('all', 'only', 'skip') }),
  async ({ rows, mode }) => {
    const load = () => discover(rows, 'login @smoke', mode)
    const tests = load()
    checkIdentity(tests, load(), rows.length)
    for (const [i, test] of tests.entries()) {
      assert.deepEqual(test.tags, ['@smoke'])
      assert.equal(test.example.index, i + 1)
      assert.equal(test.pending, mode === 'skip' || rows[i].skip)
      if (test.pending) continue
      assert.equal(test.inject.current, rows[i].data)
      const args = await getInjectedArguments(({ current }) => current, test)
      assert.equal(args.current, rows[i].data)
      assert.deepEqual(
        test.opts.data,
        rows.map(r => r.data),
      )
      assert(!('data' in serializeTest(test).opts))
    }
  },
]

export const maskedExamples = [
  fc.array(fc.string(), { minLength: 2, maxLength: 8 }),
  async values => {
    const register = prefix => registerRows(values.map(value => ({ password: secret(prefix + value) })))
    const load = prefix => distinguishExamples(register(prefix))
    const tests = load('hidden-value')
    checkIdentity(tests, load('changed-value'), values.length)
    const combined = [...register('hidden-value'), ...register('other-value')]
    distinguishExamples(combined)
    distinguishExamples(combined)
    assert.deepEqual(
      combined.map(t => t.title),
      combined.map((_, i) => (i ? tests[0].title + ' [example ' + (i + 1) + ']' : tests[0].title)),
    )
    assert.equal(new Set(combined.map(t => t.uid)).size, combined.length)
    assert.equal(tests[0].title, 'login | {"password":"*****"}')
    for (const test of tests) assert(!JSON.stringify(serializeTest(test)).includes('hidden-value'))
  },
]

export const outlineIdentity = [
  fc.array(fc.constantFrom('sam', 'sam [example 2]', 'guest', '役割', '$&', '<role>'), { minLength: 2, maxLength: 9 }),
  async names => {
    const blocks = names.map((name, i) => `    Examples:\n      | user | role |\n      | ${name} | ${i} |`)
    const source = 'Feature: accounts\n  Scenario Outline: login <user> as <user>\n    Given <role>\n' + blocks.join('\n') + '\n'
    const load = () => distinguishExamples(parseFeature(source, 'accounts.feature').tests)
    const tests = load()
    checkIdentity(tests, load(), names.length)
    tests.forEach((test, i) => assert(test.title.startsWith(`login ${names[i]} as ${names[i]}`)))
    assert.deepEqual(
      tests.map(t => t.example.index),
      names.map((_, i) => i + 1),
    )
  },
]

export const exampleFiles = [
  fc.record({
    name: fc.constantFrom('checkout', 'x'.repeat(150), '界'.repeat(100), '🚀'.repeat(60), '../a:b\\c?*', 'CON', 'line\nbreak'),
    hook: fc.boolean(),
    unique: fc.boolean(),
  }),
  async ({ name, hook, unique }) => {
    const tests = discover([{ value: 'private-a' }, { value: 'private-b' }, { value: 'private-a' }], name)
    const filenames = tests.map(test => {
      const original = testToFileName(test, { unique })
      if (hook) test.ctx = { test: { type: 'hook', title: 'after each' } }
      const file = testToFileName(test, { unique })
      if (hook) assert.notEqual(file, original)
      assert.notEqual(file, testToFileName(test, { unique, suffix: 'other' }))
      assert(Buffer.byteLength(file) <= 100)
      assert.match(file, /^[\p{L}\p{N}_-]+$/u)
      assert(!file.includes('private'))
      assert.equal(file, testToFileName(test, { unique }))
      return file.toLowerCase()
    })
    assert.equal(new Set(filenames).size, tests.length)
  },
]

export const rowSources = [
  fc.array(fc.constantFrom('alice', 'bob', '東京', 'a@b', ''), { minLength: 2, maxLength: 8 }),
  async users => {
    const table = new DataTable(['user'])
    for (const user of users) table.add([user])
    const rows = users.map(user => ({ user }))
    function* generate() {
      yield* rows
    }
    const expected = discover(rows).map(test => test.uid)
    for (const source of [table, generate, () => table.rows]) {
      assert.deepEqual(
        discover(source).map(test => test.uid),
        expected,
      )
    }

    const callbacks = []
    const context = { Before: fn => callbacks.push(fn), After: fn => callbacks.push(fn) }
    addDataContext(context)
    const data = context.Data(users)
    const calls = []
    data.Before(({ current }) => calls.push(current))
    data.After(({ current }) => calls.push(current))
    for (const test of discover(users)) {
      for (const callback of callbacks) callback({ test })
    }
    assert.deepEqual(
      calls,
      users.flatMap(user => [user, user]),
    )
  },
]

export const retryReporting = [
  fc.array(fc.record({ retries: fc.nat(4), failures: fc.nat(5) }), { minLength: 2, maxLength: 6 }),
  async rows => {
    const tests = discover(rows.map(() => ({})))
    const result = new Result()
    const previous = event.dispatcher
    const stub = sinon.stub(container, 'result').returns(result)
    event.dispatcher = new EventEmitter()
    try {
      enhanceRetries()
      registerResults()
      for (const [index, { retries, failures }] of rows.entries()) {
        let test = tests[index]
        for (let attempt = 0; attempt <= Math.min(retries, failures); attempt++) {
          if (attempt) test = test.clone()
          test.currentRetry(attempt)
          event.emit(event.test.before, test)
          test.state = attempt < failures ? 'failed' : 'passed'
          event.emit(event.test[test.state], test)
          assert.equal(result.tests.length, index + 1)
          assert.equal(result.tests[index].uid, tests[index].uid)
          assert.equal(result.tests[index].currentRetry(), attempt)
        }
      }
      assert.deepEqual(
        result.tests.map(t => t.state),
        rows.map(row => (row.failures > row.retries ? 'failed' : 'passed')),
      )
    } finally {
      stub.restore()
      event.dispatcher = previous
    }
  },
]
