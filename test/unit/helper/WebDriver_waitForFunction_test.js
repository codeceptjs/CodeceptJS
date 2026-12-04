import { expect } from 'chai'
import WebDriver from '../../../lib/helper/WebDriver.js'

describe('WebDriver waitForFunction', () => {
  it('should report the timeout when the condition is never met', async () => {
    const helper = new WebDriver({ url: 'http://localhost', browser: 'chrome', waitForTimeout: 300 })
    helper.browser = {
      execute: async () => false,
      waitUntil: async (condition, { timeout, timeoutMsg }) => {
        expect(timeout).to.equal(300)
        throw new Error(timeoutMsg)
      },
    }
    let err
    try {
      await helper.waitForFunction(() => true)
    } catch (e) {
      err = e
    }
    expect(err.message).to.equal('waitForFunction: condition was not met within 0.3 sec')
  })
})
