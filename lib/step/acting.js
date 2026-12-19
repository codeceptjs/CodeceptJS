const NON_ACTING_STEP = /^(see|dontSee|grab|wait)/

/**
 * Whether a step acts on the page: true for helper steps except see*, dontSee*, grab*, wait*
 * @param {CodeceptJS.Step} step
 * @returns {boolean}
 */
function isActingStep(step) {
  if (!step || typeof step.name !== 'string') return false
  if (typeof step.isMetaStep === 'function' && step.isMetaStep()) return false
  return !NON_ACTING_STEP.test(step.name)
}

export { isActingStep }
export default isActingStep
