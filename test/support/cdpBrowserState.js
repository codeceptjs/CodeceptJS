import http from 'http'
import { expect } from 'chai'

export default function browserStateTests(createHelper) {
  describe('browser state between tests', () => {
    let server
    let port
    let I

    before(async () => {
      server = http.createServer((req, res) => {
        if (req.url === '/set') res.setHeader('Set-Cookie', ['session=1; Path=/; HttpOnly', 'nested=1; Path=/nested'])
        res.setHeader('Content-Type', 'text/html')
        res.end(`<html><body><p id="cookies">${req.headers.cookie || ''}</p></body></html>`)
      })
      await new Promise(resolve => server.listen(0, resolve))
      port = server.address().port
    })

    after(() => {
      server.closeAllConnections()
      server.close()
    })

    afterEach(async () => {
      await I._after()
      await I._finishTest()
    })

    const url = (host, path) => `http://${host}:${port}${path}`

    const sentCookies = async address => {
      await I.amOnPage(address)
      return I.executeScript(() => document.getElementById('cookies').textContent)
    }

    const setState = async () => {
      await I.amOnPage(url('localhost', '/set'))
      await I.amOnPage(url('127.0.0.1', '/set'))
      await I.executeScript(() => {
        localStorage.setItem('token', '1')
        sessionStorage.setItem('token', '1')
      })
    }

    const storedToken = () => I.executeScript(() => localStorage.getItem('token') || sessionStorage.getItem('token'))

    const startNextTest = async options => {
      I = createHelper({ url: url('127.0.0.1', ''), ...options })
      await I._before()
      await setState()
      await I._after()
      await I._before()
    }

    it('cleans cookies of every site and storage by default', async () => {
      await startNextTest()
      expect(await sentCookies(url('127.0.0.1', '/'))).to.equal('')
      expect(await storedToken()).to.equal(null)
      expect(await sentCookies(url('127.0.0.1', '/nested/'))).to.equal('')
      expect(await sentCookies(url('localhost', '/'))).to.equal('')
    })

    it('keeps cookies but cleans storage with keepCookies', async () => {
      await startNextTest({ keepCookies: true })
      expect(await sentCookies(url('127.0.0.1', '/'))).to.equal('session=1')
      expect(await storedToken()).to.equal(null)
    })

    it('keeps cookies with keepBrowserState', async () => {
      await startNextTest({ keepBrowserState: true })
      expect(await sentCookies(url('127.0.0.1', '/'))).to.equal('session=1')
    })

    it('clearCookie without a name clears cookies of every site', async () => {
      I = createHelper({ url: url('127.0.0.1', '') })
      await I._before()
      await setState()
      await I.clearCookie()
      expect(await sentCookies(url('127.0.0.1', '/nested/'))).to.equal('')
      expect(await sentCookies(url('localhost', '/'))).to.equal('')
    })
  })
}
