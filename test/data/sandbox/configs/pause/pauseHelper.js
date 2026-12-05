import Helper from '../../../../../lib/helper.js'
import AssertionFailedError from '../../../../../lib/assert/error.js'

class PauseHelper extends Helper {
  doStep(name) {
    console.log(`step done: ${name}`)
  }

  failStep() {
    throw new Error('step failed on purpose')
  }

  seeThing(thing) {
    if (thing !== 'thing') {
      throw new AssertionFailedError({ subject: 'page', needle: thing }, 'expected {{subject}} to include "{{needle}}"')
    }
  }

  async failAfterMs(ms) {
    await new Promise(resolve => setTimeout(resolve, ms))
    throw new Error('late failure')
  }

  waitMs(ms) {
    return new Promise(resolve => setTimeout(resolve, ms))
  }
}

export default PauseHelper
