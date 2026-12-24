import MetaStep from './meta.js'
import event from '../event.js'

let currentSection

class Section {
  constructor(name = '') {
    this.name = name

    this.metaStep = new MetaStep(null, name)

    this.endWithTest = () => this.end()

    this.attachMetaStep = step => {
      if (currentSection !== this) return
      if (!step) return
      const metaStep = getRootMetaStep(step)

      if (metaStep !== this.metaStep) {
        metaStep.metaStep = this.metaStep
      }
    }
  }

  hidden() {
    this.metaStep.collapsed = true
    return this
  }

  start() {
    if (currentSection) currentSection.end()
    currentSection = this
    event.dispatcher.prependListener(event.step.before, this.attachMetaStep)
    event.dispatcher.once(event.test.finished, this.endWithTest)
    return this
  }

  end() {
    if (currentSection === this) currentSection = null
    event.dispatcher.off(event.step.before, this.attachMetaStep)
    event.dispatcher.off(event.test.finished, this.endWithTest)
    return this
  }

  /**
   * @returns {Section}
   */
  static current() {
    return currentSection
  }
}

function getRootMetaStep(step) {
  if (step.metaStep) return getRootMetaStep(step.metaStep)
  return step
}

export default Section
