import { expect } from 'chai'
import sinon from 'sinon'
import WebDriverProtocol from 'webdriver'
import WebDriver from '../../../lib/helper/WebDriver.js'

describe('WebDriver #_session', () => {
  let wd
  let newSession

  beforeEach(async () => {
    wd = new WebDriver({ url: 'http://localhost', browser: 'chrome', host: 'a', port: 8080 })
    await wd._init()
    newSession = sinon.stub(WebDriverProtocol, 'newSession').rejects(new Error('not started'))
  })

  afterEach(() => sinon.restore())

  const start = (session, config) => session.start('customer', config).catch(() => {})

  it('should not use the config of a session for the next browser', async () => {
    await start(wd._session(), { host: 'b', port: 80, browser: 'firefox' })
    await wd._startBrowser().catch(() => {})

    const [session, next] = newSession.args.map(([params]) => params)
    expect(session).to.include({ hostname: 'b', port: 80 })
    expect(session.capabilities.browserName).to.equal('firefox')
    expect(next).to.include({ hostname: 'a', port: 8080 })
    expect(next.capabilities.browserName).to.equal('chrome')
  })

  it('should block the resources of a session', async () => {
    const browser = {
      capabilities: { webSocketUrl: 'ws://b' },
      getWindowHandle: async () => '1',
      sessionSubscribe: sinon.stub().resolves(),
      networkAddIntercept: sinon.stub().resolves({ intercept: '1' }),
      on: sinon.stub(),
    }
    newSession.resolves(browser)
    wd._resizeWindowIfNeeded = async () => {}
    wd._defineBrowserTimeout = async () => {}

    await wd._session().start('customer', { blockResources: ['image'] })
    expect(browser.networkAddIntercept.callCount).to.equal(1)

    await wd._session().start('seller', {})
    expect(browser.networkAddIntercept.callCount).to.equal(1)
  })

  it('should use the options of a session only inside of it', async () => {
    const browser = { $$: () => [] }
    wd.browser = browser
    wd.context = wd.root
    const session = wd._session()
    await start(session, { url: 'http://customer' })
    expect(wd.options.url).to.equal('http://localhost')

    await session.loadVars(browser)
    expect(wd.options.url).to.equal('http://customer')

    await session.restoreVars()
    expect(wd.options.url).to.equal('http://localhost')
  })
})
