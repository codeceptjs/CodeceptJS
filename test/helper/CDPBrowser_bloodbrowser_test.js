import http from 'http'
import path from 'path'
import { fileURLToPath } from 'url'
import { dirname } from 'path'
import { expect } from 'chai'
import BloodBrowser from '../../lib/helper/BloodBrowser.js'
import TestHelper from '../support/TestHelper.js'
import * as webApiTests from './webapi.js'
import browserStateTests from '../support/cdpBrowserState.js'
import browserRequestTests from '../support/browserRequestTests.js'
import BrowserRequest from '../../lib/helper/BrowserRequest.js'
import Cassette from '../../lib/helper/network/cassette.js'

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

  browserRequestTests(config => new BloodBrowser(config), {
    skip: ['reports and mocks requests of a new tab', 'reports requests of a tab opened by the page', 'reports and mocks requests of a session'],
  })

  webApiTests.tests()
})

describe('BloodBrowser helper with BrowserRequest', function () {
  this.timeout(35000)

  let server
  let received
  let browser
  let requests

  const start = async (config, prepare = () => {}) => {
    browser = new BloodBrowser({ url: `http://127.0.0.1:${server.address().port}`, ...config })
    requests = new BrowserRequest({ timeout: 3 })
    Object.defineProperty(requests, 'helpers', { value: { BloodBrowser: browser } })
    await requests._init()
    prepare()
    await browser._before()
    await requests._before()
    await browser.amOnPage('/')
    received = []
  }

  const load = path => browser.executeScript(path => fetch(path).then(res => res.text(), () => 'failed'), path)

  const loadImage = path =>
    browser.executeScript(path => {
      const img = new Image()
      return new Promise(resolve => {
        img.onload = () => resolve('loaded')
        img.onerror = () => resolve('failed')
        img.src = path
      })
    }, path)

  before(async () => {
    server = http.createServer((req, res) => {
      received.push(req.url)
      res.setHeader('Content-Type', 'text/html')
      res.end('server')
    })
    received = []
    await new Promise(resolve => server.listen(0, resolve))
  })

  after(() => {
    server.closeAllConnections()
    server.close()
  })

  afterEach(async () => {
    await browser._after()
    await requests._after()
    await browser._finishTest()
  })

  it('mocks a resource blocked by blockResources and keeps blocking others', async () => {
    await start({ blockResources: ['image'] })
    await requests.mockRequest({ url: '/mocked.png', headers: { 'Content-Type': 'image/svg+xml' }, body: '<svg xmlns="http://www.w3.org/2000/svg" width="1" height="1"/>' })
    expect(await loadImage('/mocked.png')).to.equal('loaded')
    expect(await loadImage('/blocked.png')).to.equal('failed')
    expect(await load('/api/user')).to.equal('server')

    await requests.stopMocking()
    expect(await loadImage('/other.png')).to.equal('failed')
    expect(received).to.eql(['/api/user'])
  })

  it('answers with a mock before a cassette', async () => {
    await start({}, () => {
      const cassette = new Cassette('c.har', { match: '**/api/**' })
      for (const path of ['/api/user', '/api/settings']) {
        cassette.record({ method: 'GET', url: `${browser.options.url}${path}` }, { status: 200, body: 'recorded' })
      }
      browser._useCassette(cassette, 'replay')
    })
    await requests.mockRequest('/api/user', 'mocked')
    expect(await load('/api/user')).to.equal('mocked')
    expect(await load('/api/settings')).to.equal('recorded')

    await requests.stopMocking()
    expect(await load('/api/user')).to.equal('recorded')
    expect(await requests.grabRequests('/api/*')).to.have.length(3)
    expect(received).to.eql([])
  })

  it('reports requests while traffic is recorded', async () => {
    await start()
    await browser.startRecordingTraffic()
    await requests.mockRequest('/api/user', { name: 'mocked' })
    await load('/api/user')
    await load('/api/settings')
    const [mocked, sent] = await browser.grabRecordedNetworkTraffics()
    expect(mocked.response.body).to.eql({ name: 'mocked' })
    expect(sent.url).to.include('/api/settings')
    expect(await requests.grabRequests('/api/*')).to.have.length(2)
    browser.stopRecordingTraffic()
  })

  it('reports the body of a request sent as a Blob', async () => {
    await start()
    await browser.executeScript(() => fetch('/api/user', { method: 'POST', body: new Blob(['{"name":"bob"}']) }))
    await requests.waitForResponse({ method: 'POST', url: '/api/user', body: { name: 'bob' } }, 2)
  })

  it('reports every request once after a reconnect', async () => {
    await start()
    await browser._finishTest()
    browser._selfManagedResolved = false
    await browser._before()
    await browser.amOnPage('/')
    await load('/api/user')
    await requests.waitForResponse('/api/user')
    expect(await requests.grabRequests('/api/user')).to.have.length(1)
  })

  it('removes mocks when the connection is closed', async () => {
    await start()
    await requests.mockRequest('/api/user', 'mocked')
    await browser.cdp.close()
    await requests.stopMocking()
  })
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
