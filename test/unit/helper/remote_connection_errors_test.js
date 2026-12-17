import assert from 'node:assert/strict'
import puppeteer from 'puppeteer'
import sinon from 'sinon'
import WebDriverProtocol from 'webdriver'
import Appium from '../../../lib/helper/Appium.js'
import Puppeteer from '../../../lib/helper/Puppeteer.js'
import WebDriver from '../../../lib/helper/WebDriver.js'
import ConnectionRefused from '../../../lib/helper/errors/ConnectionRefused.js'
import RemoteBrowserConnectionRefused from '../../../lib/helper/errors/RemoteBrowserConnectionRefused.js'

describe('remote browser connection errors', () => {
  afterEach(() => sinon.restore())

  for (const { Helper, options, transport, method, refused } of [
    {
      Helper: Appium,
      options: { platform: 'Android', desiredCapabilities: { platformName: 'Android' } },
      transport: WebDriverProtocol,
      method: 'newSession',
      refused: ConnectionRefused,
    },
    {
      Helper: WebDriver,
      options: { browser: 'chrome', url: 'http://localhost' },
      transport: WebDriverProtocol,
      method: 'newSession',
      refused: ConnectionRefused,
    },
    {
      Helper: Puppeteer,
      options: { chrome: { browserWSEndpoint: 'ws://localhost' } },
      transport: puppeteer,
      method: 'connect',
      refused: RemoteBrowserConnectionRefused,
    },
  ]) {
    async function connect(error) {
      const helper = new Helper(options)
      await helper._init()
      sinon.stub(transport, method).rejects(error)
      return helper._startBrowser()
    }

    it(`preserves authentication failures from ${Helper.name}`, async () => {
      const error = new Error('HTTP 401 Unauthorized')
      await assert.rejects(connect(error), actual => actual === error)
    })

    it(`reports refused connections from ${Helper.name}`, async () => {
      await assert.rejects(connect(new Error('connect ECONNREFUSED')), refused)
    })
  }
})
