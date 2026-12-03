import { expect } from 'chai'
import WebDriver from '../../../lib/helper/WebDriver.js'
import AssertionFailedError from '../../../lib/assert/error.js'

const element = { 'element-6066-11e4-a52e-4f735466cecf': 'element-id' }
const staleError = () => new Error('stale element reference: stale element not found')

function createHelper(getText, locate = async () => [element]) {
  const helper = new WebDriver({ url: 'http://localhost', browser: 'chrome', waitForTimeout: 300 })
  helper._locate = locate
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
      if (calls === 1) throw staleError()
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
      throw staleError()
    })
    const err = await failure(helper.see('Welcome'))
    expect(err.message).to.include('stale element reference')
  })

  it('should retry dontSee as well', async () => {
    let calls = 0
    const helper = createHelper(() => {
      calls++
      if (calls === 1) throw staleError()
      return 'Welcome'
    })
    await helper.dontSee('Goodbye')
    expect(calls).to.equal(2)
  })
})

describe('WebDriver see after a navigation', () => {
  it('should retry while the context element is not in DOM yet', async () => {
    let calls = 0
    const helper = createHelper(() => 'Welcome', async () => {
      calls++
      return calls === 1 ? [] : [element]
    })
    await helper.see('Welcome', '.result')
    expect(calls).to.equal(2)
  })

  it('should retry while the old page is still displayed', async () => {
    let calls = 0
    const helper = createHelper(() => {
      calls++
      return calls === 1 ? 'Information' : '[rus] => First'
    })
    await helper.see('[rus] => First')
    expect(calls).to.equal(2)
  })

  it('should fail with an assertion error when the text never appears', async () => {
    let calls = 0
    const helper = createHelper(() => {
      calls++
      return 'Information'
    })
    const err = await failure(helper.see('[rus] => First'))
    expect(err).to.be.instanceOf(AssertionFailedError)
    expect(err.inspect()).to.include('[rus] => First')
    expect(calls).to.be.greaterThan(1)
  })

  it('should not wait in dontSee when the text is present', async () => {
    let calls = 0
    const helper = createHelper(() => {
      calls++
      return 'Welcome'
    })
    const err = await failure(helper.dontSee('Welcome'))
    expect(err).to.be.instanceOf(AssertionFailedError)
    expect(calls).to.equal(1)
  })
})
