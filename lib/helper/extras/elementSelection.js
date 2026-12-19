import store from '../../store.js'
import output from '../../output.js'
import Secret from '../../secret.js'
import WebElement from '../../element/WebElement.js'
import { isActingStep } from '../../step/acting.js'
import MultipleElementsFound from '../errors/MultipleElementsFound.js'

function resolveElementIndex(value) {
  if (value === 'first') return 1
  if (value === 'last') return -1
  return value
}

function isStrictStep(opts, helper) {
  if (opts?.exact === true || opts?.strictMode === true) return true
  if (opts?.exact === false || opts?.strictMode === false) return false
  return helper.options.strict
}

function pickElement(els, locator, helper) {
  const opts = store.currentStep?.opts
  const rawIndex = opts?.elementIndex
  const elementIndex = resolveElementIndex(rawIndex)

  if (elementIndex != null) {
    if (els.length === 1) return els[0]

    if (!Number.isInteger(elementIndex) || elementIndex === 0) {
      throw new Error(`elementIndex must be a non-zero integer or 'first'/'last', got: ${rawIndex}`)
    }

    let idx
    if (elementIndex > 0) {
      idx = elementIndex - 1
      if (idx >= els.length) {
        throw new Error(`elementIndex ${elementIndex} exceeds the number of elements found (${els.length}) for "${locator}"`)
      }
    } else {
      idx = els.length + elementIndex
      if (idx < 0) {
        throw new Error(`elementIndex ${elementIndex} exceeds the number of elements found (${els.length}) for "${locator}"`)
      }
    }

    output.debug(`[Elements] Using element #${elementIndex} out of ${els.length}`)
    return els[idx]
  }

  if (isStrictStep(opts, helper)) {
    if (els.length > 1) {
      const webElements = Array.from(els).map(el => new WebElement(el, helper))
      throw new MultipleElementsFound(locator, webElements)
    }
  }

  if (els.length > 1) output.debug(`[Elements] Using first element out of ${els.length}`)
  return els[0]
}

async function selectElement(els, locator, helper) {
  const el = pickElement(els, locator, helper)
  await recordStepElement(el, helper)
  return el
}

function hasSecretArgs(step) {
  return (step.args || []).some(arg => arg instanceof Secret || (arg && typeof arg === 'object' && Object.values(arg).some(v => v instanceof Secret)))
}

async function recordStepElement(el, helper) {
  const step = store.currentStep
  if (!el || !step || !isActingStep(step)) return null
  if (helper?.isWeb === false) return null

  const native = el instanceof WebElement ? el._element : el
  if (!Array.isArray(step.elements) || step.element?.released) {
    step.elements = []
    step.element = null
  }
  const existing = step.elements.find(recorded => recorded._element === native)
  if (existing) return existing

  const webElement = el instanceof WebElement ? el : new WebElement(el, helper)
  step.elements.push(webElement)
  if (!step.element) step.element = webElement

  if (!store.saveStepTargetElement) return webElement

  await webElement.preload({ maskValue: hasSecretArgs(step) })
  if (webElement === step.element && webElement.preloaded && output.level() >= 2) {
    output.print(' '.repeat(output.stepShift + 2), output.colors.dim(`↳ ${webElement.html}`))
  }
  return webElement
}

export { selectElement, recordStepElement }
