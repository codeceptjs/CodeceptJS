import { expect } from 'chai'
import WebDriver from '../../../lib/helper/WebDriver.js'

const element = { 'element-6066-11e4-a52e-4f735466cecf': 'element-id' }

function createHelper(getText) {
  const helper = new WebDriver({ url: 'http://localhost', browser: 'chrome', waitForTimeout: 300 })
  helper._locate = async () => [element]
  helper.browser = { getElementText: async () => getText() }
  return helper
}

async function failure(promise) {
  try {
    await promise
  } catch (err) {
    return err
  }
  throw new Error('step passed')
}

describe('WebDriver see with stale elements', () => {
  it('should retry when the element becomes stale after a navigation', async () => {
    let calls = 0
    const helper = createHelper(() => {
      calls++
      if (calls === 1) throw new Error('stale element reference: stale element not found')
      return 'Welcome'
    })
    await helper.see('Welcome')
    expect(calls).to.equal(2)
  })

  it('should not retry errors that are not about stale elements', async () => {
    let calls = 0
    const helper = createHelper(() => {
      calls++
      throw new Error('session deleted because of page crash')
    })
    const err = await failure(helper.see('Welcome'))
    expect(err.message).to.include('page crash')
    expect(calls).to.equal(1)
  })

  it('should fail when the element stays stale until the timeout', async () => {
    const helper = createHelper(() => {
      throw new Error('stale element reference: stale element not found')
    })
    const err = await failure(helper.see('Welcome'))
    expect(err.message).to.include('stale element reference')
  })

  it('should retry dontSee as well', async () => {
    let calls = 0
    const helper = createHelper(() => {
      calls++
      if (calls === 1) throw new Error('stale element reference')
      return 'Welcome'
    })
    await helper.dontSee('Goodbye')
    expect(calls).to.equal(2)
  })
})
