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

function element(purpose, locator, fn) {
  let stepConfig
  if (StepConfig.isStepConfig(arguments[arguments.length - 1])) {
    stepConfig = arguments[arguments.length - 1]
  }

  if (!fn || fn === stepConfig) {
    fn = locator
    locator = purpose
    purpose = 'first element'
  }

  const step = prepareStep(purpose, locator, fn)
  if (!step) return

  return executeStep(
    step,
    async () => {
      const els = await step.helper._locate(locator)
      output.debug(`Found ${els.length} elements, using first element`)
      if (!els.length) throw new ElementNotFound(locator)

      const wrapped = new WebElement(els[0], step.helper)
      return fn(wrapped)
    },
    stepConfig,
  )
}

function eachElement(purpose, locator, fn) {
  if (!fn) {
    fn = locator
    locator = purpose
    purpose = 'for each element'
  }

  const step = prepareStep(purpose, locator, fn)
  if (!step) return

  return executeStep(step, async () => {
    const els = await step.helper._locate(locator)
    output.debug(`Found ${els.length} elements for each elements to iterate`)

    const errs = []
    let i = 0
    for (const el of els) {
      try {
        const wrapped = new WebElement(el, step.helper)
        await fn(wrapped, i)
      } catch (err) {
        output.error(`eachElement: failed operation on element #${i} ${el}`)
        errs.push(err)
      }
      i++
    }

    if (errs.length) {
      throw errs[0]
    }
  })
}

function expectElement(locator, fn) {
  const step = prepareStep('expect element to be', locator, fn)
  if (!step) return

  return executeStep(step, async () => {
    const els = await step.helper._locate(locator)
    output.debug(`Found ${els.length} elements, first will be used for assertion`)
    if (!els.length) throw new ElementNotFound(locator)

    const wrapped = new WebElement(els[0], step.helper)
    const result = await fn(wrapped)
    const assertion = truth(`element (${new Locator(locator)})`, fn.toString())
    assertion.assert(result)
  })
}

function expectAnyElement(locator, fn) {
  const step = prepareStep('expect any element to be', locator, fn)
  if (!step) return

  return executeStep(step, async () => {
    const els = await step.helper._locate(locator)
    output.debug(`Found ${els.length} elements, at least one should pass the assertion`)

    const assertion = truth(`any element of (${new Locator(locator)})`, fn.toString())

    let found = false
    for (const el of els) {
      const wrapped = new WebElement(el, step.helper)
      const result = await fn(wrapped)
      if (result) {
        found = true
        break
      }
    }
    if (!found) throw assertion.getException()
  })
}

function expectAllElements(locator, fn) {
  const step = prepareStep('expect all elements', locator, fn)
  if (!step) return

  return executeStep(step, async () => {
    const els = await step.helper._locate(locator)
    output.debug(`Found ${els.length} elements, all should pass the assertion`)

    let i = 1
    for (const el of els) {
      output.debug(`checking element #${i}: ${el}`)
      const wrapped = new WebElement(el, step.helper)
      const result = await fn(wrapped)
      const assertion = truth(`element #${i} of (${new Locator(locator)})`, humanizeFunction(fn))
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

function prepareStep(purpose, locator, fn) {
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

  const step = new FuncStep(`${purpose} within "${new Locator(locator)}" ${isAssertion ? 'to be' : 'to'}`)
  step.setHelper(helper)
  step.setArguments([humanizeFunction(fn)]) // user defined function is a passed argument

  return step
}

async function executeStep(step, action, stepConfig) {
  step.setCallable(action)
  return recordStep(step, stepConfig ? [...step.args, stepConfig] : [...step.args])
}
