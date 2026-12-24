import { expect } from 'chai'
import sinon from 'sinon'
import WebDriver from '../../../lib/helper/WebDriver.js'

describe('WebDriver #defineTimeout', () => {
  let wd

  beforeEach(() => {
    wd = new WebDriver({ url: 'http://localhost', browser: 'chrome' })
    wd.browser = { setTimeout: sinon.stub().resolves() }
  })

  it('should send "page load" as pageLoad', async () => {
    await wd.defineTimeout({ script: 5000, 'page load': 10000 })
    expect(wd.browser.setTimeout.firstCall.args[0]).to.eql({ script: 5000, pageLoad: 10000 })
  })

  it('should not add pageLoad when it is not set', async () => {
    await wd.defineTimeout({ implicit: 0 })
    expect(wd.browser.setTimeout.firstCall.args[0]).to.eql({ implicit: 0 })
  })
})
