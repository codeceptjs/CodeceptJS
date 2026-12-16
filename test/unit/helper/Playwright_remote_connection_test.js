import assert from 'node:assert/strict'
import playwright from 'playwright'
import sinon from 'sinon'
import Playwright from '../../../lib/helper/Playwright.js'
import RemoteBrowserConnectionRefused from '../../../lib/helper/errors/RemoteBrowserConnectionRefused.js'

describe('Playwright remote connection errors', () => {
  afterEach(() => sinon.restore())

  for (const method of ['connect', 'connectOverCDP']) {
    function connect(error) {
      const helper = new Playwright({
        browser: 'chromium',
        chromium: { browserWSEndpoint: 'ws://localhost', cdpConnection: method === 'connectOverCDP' },
      })
      sinon.stub(playwright.chromium, method).rejects(error)
      return helper._startBrowser()
    }

    it(`preserves authentication failures from ${method}`, async () => {
      const error = new Error('HTTP 401 Unauthorized')
      await assert.rejects(connect(error), actual => actual === error)
    })

    it(`reports refused connections from ${method}`, async () => {
      await assert.rejects(connect(new Error('connect ECONNREFUSED')), RemoteBrowserConnectionRefused)
    })
  }
})
