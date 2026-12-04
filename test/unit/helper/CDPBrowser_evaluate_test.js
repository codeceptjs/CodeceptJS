import { expect } from 'chai'
import CDPBrowser from '../../../lib/helper/CDPBrowser.js'
import AssertionFailedError from '../../../lib/assert/error.js'

const destroyed = () => new Error('Execution context was destroyed.')

function createHelper(send) {
  const helper = new CDPBrowser({ url: 'http://localhost', waitForTimeout: 0.3, pollInterval: 10 })
  helper.cdp = { send }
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

describe('CDPBrowser reads during a navigation', () => {
  it('should retry a read when the execution context is destroyed', async () => {
    let calls = 0
    const helper = createHelper(async () => {
      calls++
      if (calls === 1) throw destroyed()
      return { result: { value: 'http://localhost/info' } }
    })
    expect(await helper.grabCurrentUrl()).to.equal('http://localhost/info')
    expect(calls).to.equal(2)
  })

  it('should retry a text check when the execution context is destroyed', async () => {
    let calls = 0
    const helper = createHelper(async () => {
      calls++
      if (calls === 1) throw destroyed()
      return { result: { value: true } }
    })
    helper._textCheckBootstrap = ';'
    expect(await helper._runTextCheck('Welcome', {})).to.equal(true)
    expect(calls).to.equal(2)
  })

  it('should fail when the context stays destroyed until the timeout', async () => {
    const helper = createHelper(async () => {
      throw destroyed()
    })
    const err = await failure(helper.grabTitle())
    expect(err.message).to.include('Execution context was destroyed')
  })

  it('should not retry a page script', async () => {
    let calls = 0
    const helper = createHelper(async () => {
      calls++
      throw destroyed()
    })
    const err = await failure(helper.executeScript(() => document.title))
    expect(err.message).to.include('Execution context was destroyed')
    expect(calls).to.equal(1)
  })

  it('should wait for the new context when installing the in-page client', async () => {
    let calls = 0
    const helper = createHelper(async () => {
      calls++
      if (calls === 1) throw destroyed()
      return { result: { value: true } }
    })
    await helper._ensureClient()
    expect(calls).to.equal(2)
  })
})

describe('CDPBrowser clicks that navigate', () => {
  it('should treat a click as done when its script dies with the old context', async () => {
    const helper = createHelper(async () => {
      throw destroyed()
    })
    expect(await helper._evaluateAction('click()', 'click')).to.eql({ found: true })
  })

  it('should not ignore a lost context for other actions', async () => {
    const helper = createHelper(async () => {
      throw destroyed()
    })
    const err = await failure(helper._evaluateAction('fill()', 'fill'))
    expect(err.message).to.include('Execution context was destroyed')
  })
})

describe('CDPBrowser url assertions', () => {
  it('should wait until the navigation changes the url', async () => {
    let calls = 0
    const helper = createHelper(async () => {
      calls++
      return { result: { value: calls < 3 ? 'http://localhost/form/aria' : 'http://localhost/info' } }
    })
    await helper.seeInCurrentUrl('/info')
    expect(calls).to.be.at.least(3)
  })

  it('should fail with the last url when it never matches', async () => {
    const helper = createHelper(async () => ({ result: { value: 'http://localhost/form/aria' } }))
    const start = Date.now()
    const err = await failure(helper.seeInCurrentUrl('/info'))
    expect(err).to.be.instanceOf(AssertionFailedError)
    expect(err.inspect()).to.include('/info')
    expect(Date.now() - start).to.be.at.least(250)
  })

  it('should not wait in dontSeeInCurrentUrl', async () => {
    let calls = 0
    const helper = createHelper(async () => {
      calls++
      return { result: { value: 'http://localhost/info' } }
    })
    const err = await failure(helper.dontSeeInCurrentUrl('/info'))
    expect(err).to.be.instanceOf(AssertionFailedError)
    expect(calls).to.equal(1)
  })
})
