import { expect } from 'chai'
import CDPBrowser from '../../../lib/helper/CDPBrowser.js'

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
})
