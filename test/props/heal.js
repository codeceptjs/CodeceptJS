import assert from 'node:assert/strict'
import { setImmediate as turn } from 'node:timers/promises'
import * as fc from 'fast-check'
import sinon from 'sinon'
import container from '../../lib/container.js'
import event from '../../lib/event.js'
import output from '../../lib/output.js'
import recorder from '../../lib/recorder.js'
import heal, { Heal } from '../../lib/heal.js'
import registerHeal from '../../lib/plugin/heal.js'
import FuncStep from '../../lib/step/func.js'
import { hopeThat, retryTo, tryTo, within } from '../../lib/effects.js'
import { injected, test as wrap } from '../../lib/mocha/asyncWrapper.js'
import { createTest } from '../../lib/mocha/test.js'
import { isolated, runTask } from './task.js'
import { recipePlan, scenarioPlan, scopePlan } from './models/heal.js'

const outcome = fc.constantFrom('sync', 'async', 'throw', 'reject')
const fixes = fc.array(outcome, { maxLength: 3 })
const plannedSteps = fc.array(fc.record({ kind: outcome, fixes }), { maxLength: 6 })

function healing(check) {
  return isolated(async input => {
    sinon.stub(output, 'print')
    sinon.stub(output, 'error')
    heal.clear()
    try {
      await check(input)
    } finally {
      heal.clear()
    }
  })
}

function setup({ healLimit, retryRule }) {
  const trace = []
  if (retryRule) recorder.retry({ retries: 1, when: () => false })
  registerHeal({ healLimit })
  function act(name, kind, step) {
    const func = new FuncStep(name)
    func.setCallable(() => {
      trace.push(name)
      return runTask(kind, new Error(name))
    })
    return func.addToRecorder([step])
  }
  for (const n of [2, 1, 0]) {
    Heal(`recipe ${n}`)
      .priority(n)
      .when(({ args: [step] }) => n < step?.fixes?.length)
      .fix(({ step }) => act(`fix ${step.args[0].id}.${n}`, step.args[0].fixes[n]))
  }
  const perform = (step, id) => act(`step ${id}`, step.kind, { ...step, id })
  return { trace, perform }
}

async function runTest(body) {
  const test = createTest('scenario', body)
  event.emit(event.test.before, test)
  const calls = []
  const done = Promise.withResolvers()
  wrap(test).fn(err => {
    calls.push(err)
    done.resolve()
  })
  await done.promise
  await turn()
  assert.equal(calls.length, 1)
  return { test, error: calls[0] }
}

export const healedScenarios = [
  fc.record({
    scenarios: fc.array(fc.record({ steps: plannedSteps, mode: fc.constantFrom('sync', 'async', 'await') }), { minLength: 1, maxLength: 3 }),
    healLimit: fc.nat(3),
    retryRule: fc.boolean(),
  }),
  healing(async ({ scenarios, healLimit, retryRule }) => {
    const { trace, perform } = setup({ healLimit, retryRule })
    let fixed = 0
    for (const { steps, mode } of scenarios) {
      const plan = scenarioPlan({ steps, healLimit })
      const bodies = {
        sync: () => {
          steps.forEach(perform)
        },
        async: async () => {
          steps.forEach(perform)
        },
        await: async () => {
          for (const [i, step] of steps.entries()) await perform(step, i)
        },
      }
      trace.length = 0
      const { test, error } = await runTest(bodies[mode])
      assert.deepEqual(trace, plan.trace)
      assert.equal(error?.message, plan.failed < 0 ? undefined : `step ${plan.failed}`)
      if (!error) assert.equal(recorder.getCurrentSessionId(), null)
      fixed += plan.healed
      assert.equal(heal.fixes.length, fixed)
      assert.equal(test.notes.filter(note => note.type === 'heal').length, plan.healed)
      assert.equal(Boolean(test.meta.healed), plan.healed > 0)
    }
  }),
]

const wrappers = {
  tryTo,
  hopeThat,
  retryTo: fn => retryTo(fn, 2, 0),
  within: fn => within('context', fn),
}

export const healedScopes = [
  fc.record({
    stack: fc.array(fc.constantFrom(...Object.keys(wrappers)), { minLength: 1, maxLength: 3 }),
    kind: fc.constantFrom('throw', 'reject'),
    fix: outcome,
    retryRule: fc.boolean(),
  }),
  healing(async ({ stack, kind, fix, retryRule }) => {
    sinon.stub(container, 'helpers').returns({})
    const { trace, perform } = setup({ healLimit: 100, retryRule })
    const plan = scopePlan(stack, fix)
    const leaf = () => {
      perform({ kind, fixes: [fix] }, 0)
      perform({ kind: 'sync' }, 1)
    }
    const scoped = stack.reduceRight((inner, name) => () => wrappers[name](inner), leaf)
    const { error } = await runTest(async () => {
      await scoped()
      await perform({ kind, fixes: ['sync'] }, 2)
      await perform({ kind: 'sync' }, 3)
    })
    assert.deepEqual(trace, plan.failed ? plan.trace : [...plan.trace, 'step 2', 'fix 2.0', 'step 3'])
    assert.equal(error?.message, plan.failed ? 'step 0' : undefined)
    if (!error) assert.equal(recorder.getCurrentSessionId(), null)
  }),
]

export const healedHooks = [
  fc.record({
    name: fc.constantFrom('before', 'after', 'beforeSuite', 'afterSuite'),
    steps: plannedSteps,
    awaited: fc.boolean(),
    healLimit: fc.nat(3),
    retryRule: fc.boolean(),
  }),
  healing(async ({ name, steps, awaited, healLimit, retryRule }) => {
    const { trace, perform } = setup({ healLimit, retryRule })
    const plan = scenarioPlan({ steps, healLimit })
    event.emit(event.test.before, createTest('scenario', () => {}))
    const hook = injected(async () => {
      for (const [i, step] of steps.entries()) {
        const result = perform(step, i)
        if (awaited) await result
      }
    }, { opts: {}, eachTest() {} }, name)
    const calls = []
    const done = Promise.withResolvers()
    hook.call({ test: {} }, err => {
      calls.push(err?.message)
      done.resolve()
    })
    await done.promise
    await turn()
    assert.deepEqual(trace, plan.trace)
    assert.deepEqual(calls, [plan.failed < 0 ? undefined : `step ${plan.failed}`])
    assert.equal(heal.fixes.length, plan.healed)
  }),
]

const stepName = fc.constantFrom('click', 'see', 'fillField')
const optional = arbitrary => fc.option(arbitrary, { nil: undefined })

export const healRecipes = [
  fc.record({
    recipes: fc.array(
      fc.record({
        priority: fc.integer({ min: -2, max: 2 }),
        steps: optional(fc.uniqueArray(stepName, { minLength: 1 })),
        when: optional(stepName),
        error: optional(fc.constantFrom('not found', 'timeout')),
        grep: optional(fc.constantFrom('@slow', '@fast')),
        url: optional(fc.constantFrom('/login', '/cart')),
      }),
      { maxLength: 8 },
    ),
    context: fc.record({
      step: stepName,
      error: fc.constantFrom('element not found', 'timeout exceeded', 'other'),
      test: fc.constantFrom('buy @slow', 'buy @fast', 'buy'),
      path: fc.constantFrom('/login', '/cart', '/'),
    }),
  }),
  healing(async ({ recipes, context }) => {
    recipes = recipes.map((recipe, i) => ({ ...recipe, name: `recipe ${i}` }))
    for (const { name, priority, steps, when, error, grep, url } of recipes) {
      const recipe = Heal(name).priority(priority)
      if (steps) recipe.steps(steps)
      if (when) recipe.when(step => step.title === when)
      if (error) recipe.error(error)
      if (grep) recipe.grep(grep)
      if (url) recipe.url(url)
      recipe.fix(() => {})
    }
    heal.contextName = context.test
    const suggestions = await heal.getCodeSuggestions({
      step: new FuncStep(context.step),
      error: new Error(context.error),
      url: 'http://localhost' + context.path,
    })
    assert.deepEqual(suggestions.map(({ name }) => name), recipePlan(recipes, context))
  }),
]
