import output from './output.js'
import store from './store.js'
import container from './container.js'
import Locator from './locator.js'
import StepConfig from './step/config.js'
import recordStep from './step/record.js'
import FuncStep from './step/func.js'
import { truth } from './assert/truth.js'
import { isFunction, humanizeFunction } from './utils.js'
import WebElement from './element/WebElement.js'
import ElementNotFound from './helper/errors/ElementNotFound.js'

function element(...args) {
  const { purpose = 'first element', target, fn, stepConfig } = parseArgs(args)

  const step = prepareStep(purpose, target, fn)
  if (!step) return

  return executeStep(
    step,
    async () => {
      const els = await findElements(step.helper, target)
      output.debug(`Found ${els.length} elements, using first element`)
      if (!els.length) throw new ElementNotFound(describe(target))

      return fn(els[0])
    },
    stepConfig,
  )
}

function eachElement(...args) {
  const { purpose = 'for each element', target, fn } = parseArgs(args)

  const step = prepareStep(purpose, target, fn)
  if (!step) return

  return executeStep(step, async () => {
    const els = await findElements(step.helper, target)
    output.debug(`Found ${els.length} elements for each elements to iterate`)

    const errs = []
    let i = 0
    for (const el of els) {
      try {
        await fn(el, i)
      } catch (err) {
        output.error(`eachElement: failed operation on element #${i} ${describe({ locator: el })}`)
        errs.push(err)
      }
      i++
    }

    if (errs.length) {
      throw errs[0]
    }
  })
}

function expectElement(...args) {
  const { target, fn } = parseArgs(args)
  const step = prepareStep('expect element to be', target, fn)
  if (!step) return

  return executeStep(step, async () => {
    const els = await findElements(step.helper, target)
    output.debug(`Found ${els.length} elements, first will be used for assertion`)
    if (!els.length) throw new ElementNotFound(describe(target))

    const result = await fn(els[0])
    const assertion = truth(`element (${describe(target)})`, fn.toString())
    assertion.assert(result)
  })
}

function expectAnyElement(...args) {
  const { target, fn } = parseArgs(args)
  const step = prepareStep('expect any element to be', target, fn)
  if (!step) return

  return executeStep(step, async () => {
    const els = await findElements(step.helper, target)
    output.debug(`Found ${els.length} elements, at least one should pass the assertion`)

    const assertion = truth(`any element of (${describe(target)})`, fn.toString())

    let found = false
    for (const el of els) {
      const result = await fn(el)
      if (result) {
        found = true
        break
      }
    }
    if (!found) throw assertion.getException()
  })
}

function expectAllElements(...args) {
  const { target, fn } = parseArgs(args)
  const step = prepareStep('expect all elements', target, fn)
  if (!step) return

  return executeStep(step, async () => {
    const els = await findElements(step.helper, target)
    output.debug(`Found ${els.length} elements, all should pass the assertion`)

    let i = 1
    for (const el of els) {
      output.debug(`checking element #${i}: ${describe({ locator: el })}`)
      const result = await fn(el)
      const assertion = truth(`element #${i} of (${describe(target)})`, humanizeFunction(fn))
      assertion.assert(result)
      i++
    }
  })
}

export { element, eachElement, expectElement, expectAnyElement, expectAllElements }

export default {
  element,
  eachElement,
  expectElement,
  expectAnyElement,
  expectAllElements,
}

function isElements(value) {
  return value instanceof WebElement || Array.isArray(value)
}

function parseArgs(args) {
  args = [...args]
  const stepConfig = StepConfig.isStepConfig(args[args.length - 1]) ? args.pop() : undefined
  const fn = args.pop()
  const purpose = args.length > 1 && !isElements(args[0]) ? args.shift() : undefined
  const target = args.length > 1 ? { root: args[0], locator: args[1] } : { locator: args[0] }
  return { purpose, target, fn, stepConfig }
}

async function findElements(helper, { root, locator }) {
  if (root) return (await Promise.all([root].flat().map(el => el.$$(locator)))).flat()
  if (isElements(locator)) return [locator].flat()
  return (await helper._locate(locator)).map(el => new WebElement(el, helper))
}

function describe({ root, locator }) {
  const name = value => (isElements(value) ? [value].flat().map(el => el.html || 'element').join(', ') : String(new Locator(value)))
  return root ? `${name(locator)} inside ${name(root)}` : name(locator)
}

function prepareStep(purpose, target, fn) {
  if (store.dryRun) return
  const helpers = Object.values(container.helpers())

  const helper = helpers.filter(h => !!h._locate)[0]

  if (!helper) {
    throw new Error('No helper enabled with _locate method with returns a list of elements.')
  }

  if (!isFunction(fn)) {
    throw new Error('Function should be passed into each element')
  }

  const isAssertion = purpose.startsWith('expect')

  const step = new FuncStep(`${purpose} within "${describe(target)}" ${isAssertion ? 'to be' : 'to'}`)
  step.setHelper(helper)
  step.setArguments([humanizeFunction(fn)]) // user defined function is a passed argument

  return step
}

async function executeStep(step, action, stepConfig) {
  step.setCallable(action)
  return recordStep(step, stepConfig ? [...step.args, stepConfig] : [...step.args])
}
