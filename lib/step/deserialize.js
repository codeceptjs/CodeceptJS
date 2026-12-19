import Step from './base.js'
import MetaStep from './meta.js'
import WebElement from '../element/WebElement.js'

const metaSteps = new Map()
const registry = new FinalizationRegistry(id => {
  if (!metaSteps.get(id)?.deref()) metaSteps.delete(id)
})

function getMetaStep(data) {
  let metaStep = metaSteps.get(data.id)?.deref()
  if (!metaStep) {
    metaStep = new MetaStep(data.actor, data.title)
    metaSteps.set(data.id, new WeakRef(metaStep))
    registry.register(metaStep, data.id)
  }
  return metaStep
}

function deserializeStep(data) {
  if (!data || data instanceof Step) return data

  const { metaStep, humanizedArgs, text, element, ...props } = data
  const step = props.id ? getMetaStep(props) : new Step(props.title)
  Object.assign(step, props)

  if (element && typeof element === 'object') {
    step.element = WebElement.fromJSON(element)
    step.elements = [step.element]
  }

  if (humanizedArgs !== undefined) step.humanizeArgs = () => humanizedArgs
  if (text !== undefined) step.toString = () => text
  step.metaStep = metaStep ? deserializeStep(metaStep) : undefined

  return step
}

export default deserializeStep
