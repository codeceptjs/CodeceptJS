import path from 'path'
import { fileURLToPath } from 'url'
import { dirname } from 'path'
import { expect } from 'chai'
import BloodBrowser from '../../lib/helper/BloodBrowser.js'
import TestHelper from '../support/TestHelper.js'
import * as webApiTests from './webapi.js'
import browserStateTests from '../support/cdpBrowserState.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const siteUrl = TestHelper.siteUrl()
let I

const isUp = url =>
  fetch(url).then(
    () => true,
    () => false,
  )

describe('BloodBrowser helper (self-managed blood-browser serve)', function () {
  this.timeout(35000)

  before(async function () {
    global.codecept_dir = path.join(__dirname, '/../data')

    if (!(await isUp(`${siteUrl}/info`))) {
      const msg = `Test app is not running on ${siteUrl} — ALL BloodBrowser tests will be skipped.\n  Start it:    php -S 127.0.0.1:8000 -t test/data/app`
      console.log(`\n  ⚠ ${msg}\n`)
      if (!process.env.CI) this.skip()
      throw new Error(msg)
    }

    I = new BloodBrowser({ url: siteUrl })
    try {
      await I._connect()
    } catch (err) {
      console.log(`\n  ⚠ ${err.message}\n`)
      if (!process.env.CI) this.skip()
      throw err
    }
    webApiTests.init({ I, siteUrl })
  })

  after(async () => I && I._finishTest())
  beforeEach(async () => I._before())
  afterEach(async () => I._after())

  it('launches its own server on a free port', async () => {
    expect(I.mode).to.equal('self-managed')
    expect(I.serverProcess.pid).to.be.a('number')
    expect(I.options.endpoint).to.equal(`http://127.0.0.1:${I.options.port}`)
  })

  it('detects a rendering engine with real input', async () => {
    expect(I.capabilities.layout).to.equal('real')
    expect(I.capabilities.screenshot).to.equal(true)
    expect(I.capabilities.video).to.equal(true)
    expect(I.capabilities.xpath).to.equal('native')
    expect(I.options.input).to.equal('cdp')
  })

  browserStateTests(config => new BloodBrowser(config))

  webApiTests.tests()
})

describe('BloodBrowser helper config and spawn lifecycle (does not touch :9222)', function () {
  this.timeout(30000)

  it('spawns blood-browser serve --cdp on loopback', () => {
    const helper = new BloodBrowser({ url: siteUrl, binaryPath: '/no/such/blood-browser' })
    expect(helper.server.args(9333)).to.deep.equal(['serve', '--cdp', '--host', '127.0.0.1', '--port', '9333'])
  })

  it('only attaches when endpoint is set explicitly', () => {
    const helper = new BloodBrowser({ url: siteUrl, endpoint: 'http://127.0.0.1:9222', binaryPath: '/no/such/blood-browser' })
    expect(helper.mode).to.equal('attach')
    expect(helper.server).to.equal(null)
    expect(helper.options.endpoint).to.equal('http://127.0.0.1:9222')
  })

  it('names its own binary, env var and releases when nothing can be resolved', async () => {
    const helper = new BloodBrowser({ url: siteUrl })
    helper._resolveBinary = () => null
    helper._probeUp = async () => false
    try {
      await helper._connect()
      throw new Error('should have thrown')
    } catch (err) {
      expect(err.message).to.include('BloodBrowser has no endpoint configured')
      expect(err.message).to.include('BLOOD_BROWSER_PATH')
      expect(err.message).to.include('blood-browser serve --cdp --host 127.0.0.1 --port 9222')
      expect(err.message).to.include('https://github.com/context-dot-dev/blood-browser/releases')
    }
  })
})
