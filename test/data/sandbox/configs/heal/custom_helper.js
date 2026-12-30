import Helper from '@codeceptjs/helper'

class CustomHelper extends Helper {
  async click(locator) {
    if (locator === 'Place order') throw new Error(`Clickable element "${locator}" was not found`)
    console.log(`clicked ${locator}`)
  }

  see(text) {
    console.log(`checked ${text}`)
  }
}

export default CustomHelper
