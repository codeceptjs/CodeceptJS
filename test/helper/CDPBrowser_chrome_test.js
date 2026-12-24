import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { dirname } from 'path'
import { expect } from 'chai'
import { spawn } from 'child_process'
import puppeteer from 'puppeteer'
import CDPBrowser from '../../lib/helper/CDPBrowser.js'
import TestHelper from '../support/TestHelper.js'
import * as webApiTests from './webapi.js'
import browserStateTests from '../support/cdpBrowserState.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = dirname(__filename)

const siteUrl = TestHelper.siteUrl()
let chrome
let I

describe('CDPBrowser (against Chrome)', function () {
  this.timeout(35000)

  before(async function () {
    global.codecept_dir = path.join(__dirname, '/../data')
    const phpUp = await fetch(`${siteUrl}/info`).then(
      () => true,
      () => false,
    )
    if (!phpUp) {
      const msg = `Test app is not running on ${siteUrl} — ALL CDPBrowser tests will be skipped.\n  Start it:    php -S 127.0.0.1:8000 -t test/data/app`
      console.log(`\n  ⚠ ${msg}\n`)
      if (!process.env.CI) this.skip()
      throw new Error(msg)
    }
    chrome = spawn(puppeteer.executablePath(), ['--headless=new', '--remote-debugging-port=9333', '--no-sandbox', '--disable-gpu', 'about:blank'], { stdio: 'ignore' })
    await new Promise(r => setTimeout(r, 2000))
    I = new CDPBrowser({ url: siteUrl, endpoint: 'http://127.0.0.1:9333' })
    await I._init()
    webApiTests.init({ I, siteUrl })
  })

  after(async () => {
    await I._finishTest()
    chrome.kill()
  })

  beforeEach(async () => I._before())
  afterEach(async () => I._after())

  it('opens a page and grabs url/title/source', async () => {
    await I.amOnPage('/')
    expect(await I.grabCurrentUrl()).to.include(':8000')
    expect(await I.grabTitle()).to.equal('TestEd Beta 2.0')
    expect(await I.grabSource()).to.include('<html')
  })

  it('records each redirect hop once its response arrived', async () => {
    await I.amOnPage('/')
    await I.startRecordingTraffic()
    await I.amOnPage('/redirect')
    await I.seeTraffic({ name: 'redirected page', url: '/info', timeout: 5 })
    const traffic = await I.grabRecordedNetworkTraffics()
    const redirect = traffic.find(t => t.url.endsWith('/redirect'))
    const info = traffic.find(t => t.url.endsWith('/info'))
    expect(redirect && redirect.response.status).to.equal(302)
    expect(info && info.response.status).to.equal(200)
    I.stopRecordingTraffic()
    I.recordedAtLeastOnce = false
  })

  it('executes scripts with arguments', async () => {
    await I.amOnPage('/')
    const val = await I.executeScript((a, b) => a + b, 2, 3)
    expect(val).to.equal(5)
  })

  it('probes capabilities on a real browser', async () => {
    await I.amOnPage('/')
    expect(I.capabilities.layout).to.equal('real')
    expect(I.capabilities.xpath).to.equal('native')
  })

  it('amOnPage does not pile extra latency on top of a JS-heavy page (regression guard)', async () => {
    const start = Date.now()
    await I.amOnPage('/view/js_heavy.php')
    const candidates = I._candidates('a')
    await I._run(candidates, 'count')
    const elapsed = Date.now() - start
    expect(elapsed).to.be.below(4000, `amOnPage + first action took ${elapsed}ms against a page with ~1.5s of post-load isolate activity`)
  })

  it('resolves relative and absolute urls', async () => {
    await I.amOnPage('/info')
    expect(await I.grabCurrentUrl()).to.include('/info')
    await I.amOnPage(`${siteUrl}/login`)
    expect(await I.grabCurrentUrl()).to.include('/login')
  })

  it('see / dontSee against page text', async () => {
    await I.amOnPage('/')
    await I.see('Welcome to test app!')
    await I.dontSee('text that is not on the page')
    try {
      await I.see('text that is not on the page')
      throw new Error('should have thrown')
    } catch (err) {
      expect(err.expected).to.equal('text that is not on the page')
    }
  })

  it('seeElementInDOM and grabNumberOfElements', async () => {
    await I.amOnPage('/')
    await I.seeElementInDOM('#area1')
    await I.dontSeeElementInDOM('#no-such-element')
    expect(await I.grabNumberOfElements('#area1 a')).to.equal(1)
  })

  it('seeElement respects visibility on real-layout browsers', async () => {
    await I.amOnPage('/form/field')
    await I.seeElement('#name')
    await I.dontSeeElement('#email')
  })

  it('grabs text, value, attribute', async () => {
    await I.amOnPage('/form/field')
    expect(await I.grabTextFrom({ css: 'label' })).to.equal('Name')
    expect(await I.grabValueFrom('#name')).to.equal('OLD_VALUE')
    expect(await I.grabAttributeFrom('#name', 'type')).to.equal('text')
    expect(await I.grabTextFromAll('label')).to.be.an('array')
  })

  it('url and title assertions', async () => {
    await I.amOnPage('/info')
    await I.seeInCurrentUrl('/info')
    await I.dontSeeInCurrentUrl('/form')
    await I.amOnPage('/')
    await I.seeInTitle('TestEd')
  })

  it('clicks by CSS and by link text', async () => {
    await I.amOnPage('/')
    await I.click('#link')
    await I.seeInCurrentUrl('/info')
    await I.amOnPage('/')
    await I.click('More info')
    await I.seeInCurrentUrl('/info')
  })

  it('forceClick works via synthetic click', async () => {
    await I.amOnPage('/')
    await I.forceClick('More info')
    await I.seeInCurrentUrl('/info')
  })

  it('fills a field by label and submits a form', async () => {
    await I.amOnPage('/form/field')
    await I.fillField('Name', 'cdp tester')
    await I.click('Submit')
    await I.waitInUrl('/form/complex', 5)
    await I.see('Thank you!')
    await I.see('cdp tester')
  })

  it('checks and unchecks options', async () => {
    await I.amOnPage('/form/checkbox')
    await I.checkOption('I Agree')
    await I.seeCheckboxIsChecked('#checkin')
    await I.uncheckOption('#checkin')
    await I.dontSeeCheckboxIsChecked('#checkin')
  })

  it('selects an option by label', async () => {
    await I.amOnPage('/form/select')
    await I.selectOption('Select your age', '21-60')
    expect(await I.grabValueFrom('#age')).to.equal('adult')
  })

  it('waits for elements and text', async () => {
    await I.amOnPage('/')
    await I.waitForElement('#area1', 2)
    await I.waitForText('Welcome', 2)
    await I.waitForFunction(() => document.readyState === 'complete', [], 2)
  })

  it('manages cookies', async () => {
    await I.amOnPage('/')
    await I.setCookie({ name: 'ctest', value: 'v1' })
    const cookie = await I.grabCookie('ctest')
    expect(cookie.value).to.equal('v1')
    await I.clearCookie('ctest')
    expect(await I.grabCookie('ctest')).to.equal(undefined)
  })

  it('takes a screenshot on capable browsers', async () => {
    global.output_dir = 'test/data/output'
    await I.amOnPage('/')
    const fileName = 'cdp_chrome.png'
    await I.saveScreenshot(fileName)
    const filePath = path.join(global.output_dir, fileName)
    try {
      expect(fs.existsSync(filePath)).to.equal(true)
      expect(fs.statSync(filePath).size).to.be.above(0)
    } finally {
      fs.rmSync(filePath, { force: true })
    }
  })

  it('rejects a cdp click on a zero-size element', async () => {
    await I.amOnPage('/form/field')
    try {
      await I.click({ css: '#email' })
      throw new Error('should have thrown')
    } catch (err) {
      expect(err.message).to.match(/zero size/)
    }
  })

  browserStateTests(config => new CDPBrowser({ endpoint: 'http://127.0.0.1:9333', ...config }))

  webApiTests.tests()
})
