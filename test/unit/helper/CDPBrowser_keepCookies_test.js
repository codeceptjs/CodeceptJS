import { expect } from 'chai'
import CDPBrowser from '../../../lib/helper/CDPBrowser.js'

async function finishTest(options, send = async () => ({})) {
  const sent = []
  const helper = new CDPBrowser({ url: 'http://localhost', ...options })
  helper.targetId = 'target'
  helper.sessionId = 'session'
  helper.cdp = {
    send: (method, params) => {
      sent.push(method)
      return send(method, params)
    },
  }
  await helper._after()
  return { helper, sent }
}

describe('CDPBrowser state between tests', () => {
  it('should clean storage and cookies by default', async () => {
    const { sent } = await finishTest()
    expect(sent).to.eql(['Runtime.evaluate', 'Target.closeTarget', 'Storage.clearCookies'])
  })

  it('should keep cookies with keepCookies', async () => {
    const { sent } = await finishTest({ keepCookies: true })
    expect(sent).to.eql(['Runtime.evaluate', 'Target.closeTarget'])
  })

  it('should keep cookies and storage with keepBrowserState', async () => {
    const { sent } = await finishTest({ keepBrowserState: true })
    expect(sent).to.eql(['Target.closeTarget'])
  })

  it('should close the page when cleaning fails', async () => {
    const { helper } = await finishTest({}, async () => {
      throw new Error('not supported')
    })
    expect(helper.targetId).to.equal(null)
  })

  it('should not wait for a frozen page', async () => {
    const { sent } = await finishTest({}, method => (method === 'Runtime.evaluate' ? new Promise(() => {}) : Promise.resolve({})))
    expect(sent).to.include('Storage.clearCookies')
  }).timeout(3000)
})
