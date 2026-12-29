import http from 'http'
import { expect } from 'chai'
import BrowserRequest from '../../lib/helper/BrowserRequest.js'
import recorder from '../../lib/recorder.js'

const PAGE = `<html><body>
  <form method="post" action="/login"><input name="user" value="jon"></form>
  <a href="/tab" target="_blank">Open tab</a>
</body></html>`
const TAB = '<html><body><script>setTimeout(() => fetch("/api/tab"), 500)</script></body></html>'

function connect(browser) {
  class ConnectedBrowserRequest extends BrowserRequest {
    get helpers() {
      return { Browser: browser, BrowserRequest: this }
    }
  }
  return new ConnectedBrowserRequest({ timeout: 3 })
}

const listen = server => new Promise(resolve => server.listen(0, () => resolve(server.address().port)))
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const failure = promise => promise.then(
  () => expect.fail('expected to fail'),
  err => err,
)
const readData = response => {
  try {
    return response.data
  } catch (err) {
    expect(err.message).to.match(/^Body of the response .* is not available: /)
  }
}

/**
 * Tests that a browser helper reports and mocks requests as BrowserRequest expects.
 *
 * @param {function} createHelper receives a config with `url` and returns a browser helper that is not started yet
 * @param {object} [options]
 * @param {string[]} [options.skip] titles of the tests that the browser can't pass
 */
export default function browserRequestTests(createHelper, { skip = [] } = {}) {
  describe('BrowserRequest', () => {
    const titles = []
    let server
    let port
    let closedPort
    let received = []
    let browser
    let I

    const test = (title, fn) => {
      titles.push(title)
      return skip.includes(title) ? it.skip(title, fn) : it(title, fn)
    }

    const respond = (req, res, body) => {
      const send = (status, content, headers = {}) => {
        const type = typeof content === 'string' ? 'text/html' : 'application/json'
        res.writeHead(status, { 'Content-Type': type, ...headers })
        res.end(typeof content === 'string' ? content : JSON.stringify(content))
      }
      const { pathname } = new URL(req.url, 'http://localhost')
      const routes = {
        '/': () => send(200, PAGE, { 'Set-Cookie': 'session=1; Path=/; HttpOnly' }),
        '/tab': () => send(200, TAB),
        '/welcome': () => send(200, '<html><body>Welcome</body></html>'),
        '/login': () => send(303, '', { Location: '/welcome' }),
        '/api/user': () => send(200, { name: 'jon' }),
        '/api/broken': () => send(500, { error: 'broken' }),
        '/api/echo': () => send(200, { method: req.method, cookie: req.headers.cookie, type: req.headers['content-type'], body }),
        '/api/hanging': () => {},
      }
      const route = routes[pathname]
      if (!route) return send(404, { error: 'not found' })
      return route()
    }

    const site = path => `http://127.0.0.1:${port}${path}`
    const otherSite = path => `http://localhost:${port}${path}`

    const startTest = async () => {
      recorder.start()
      await browser._before()
      await I._before()
    }

    const endTest = async () => {
      await browser._after()
      await I._after()
      recorder.reset()
      recorder.stop()
    }

    const sendLater = (url, delay = 0) =>
      browser.executeScript(({ url, delay }) => {
        setTimeout(() => fetch(url).catch(() => {}), delay)
      }, { url, delay })

    const fetchFromPage = (url, options = {}) =>
      browser.executeScript(async ({ url, options }) => {
        try {
          const response = await fetch(url, options)
          return { status: response.status, type: response.headers.get('content-type'), body: await response.text() }
        } catch (err) {
          return { error: String(err) }
        }
      }, { url, options })

    before(async () => {
      server = http.createServer((req, res) => {
        received.push(`${req.method} ${req.url}`)
        let body = ''
        req.on('data', chunk => (body += chunk))
        req.on('end', () => respond(req, res, body))
      })
      port = await listen(server)
      const closed = http.createServer()
      closedPort = await listen(closed)
      await new Promise(resolve => closed.close(resolve))

      browser = await createHelper({ url: site('') })
      if (browser._init) await browser._init()
      I = connect(browser)
      await I._init()
      if (browser._beforeSuite) await browser._beforeSuite()
    })

    after(async () => {
      for (const hook of ['_afterSuite', '_finishTest', '_cleanup']) {
        if (browser?.[hook]) await browser[hook]()
      }
      server.closeAllConnections()
      server.close()
    })

    beforeEach(async () => {
      received = []
      await startTest()
      await browser.amOnPage(site('/'))
    })

    afterEach(() => endTest())

    describe('checks', () => {
      test('sees a request sent before the check', async () => {
        await fetchFromPage('/api/user')
        await sleep(300)
        await I.seeRequest('GET', '/api/user', 0)
        await I.seeResponse('GET', '/api/user', 200, 0)
        await recorder.drain()
      })

      test('sees a request sent later without blocking', async () => {
        await sendLater('/api/user', 700)
        const startedAt = Date.now()
        await I.seeRequest('/api/user', 3)
        await I.seeResponse('/api/user', 200, 3)
        expect(Date.now() - startedAt).to.be.below(300)
        expect(received).to.not.include('GET /api/user')
        await recorder.drain()
      })

      test('waits for a request sent later', async () => {
        await sendLater('/api/user?page=1', 700)
        const request = await I.waitForRequest('GET', '/api/user', 3)
        expect(request).to.include({ method: 'GET', url: site('/api/user?page=1') })
        expect(request.headers).to.be.an('object')
      })

      test('reports a hanging request when it is sent', async () => {
        await sendLater('/api/hanging')
        await I.waitForRequest('/api/hanging', 2)
        await I.seeResponse('/api/hanging', null, 0.3)
        const err = await failure(recorder.drain())
        expect(err.message).to.include('expected response /api/hanging to be received within 0.3 sec')
        expect(err.message).to.include(`GET ${site('/api/hanging')} (no response)`)
      })

      test('reports a refused connection', async () => {
        const url = `http://127.0.0.1:${closedPort}/api/refused`
        expect(await fetchFromPage(url)).to.have.property('error')
        await I.waitForRequest('/api/refused', 2)
        await I.seeResponse('/api/refused', null, 0.5)
        expect((await failure(recorder.drain())).message).to.include(`GET ${url} (failed: `)
      })

      test('reports a response with an error status', async () => {
        await sendLater('/api/broken')
        expect(await I.waitForResponse('/api/broken', 500)).to.deep.include({ status: 500, data: { error: 'broken' } })
        await I.dontSeeResponse('/api/broken', 200, 0.1)
        await recorder.drain()
      })

      test('reports a form submit and its redirect', async () => {
        await browser.executeScript(() => {
          setTimeout(() => document.querySelector('form').submit())
        })
        expect(await I.waitForRequest('POST', '/login')).to.include({ body: 'user=jon' })
        const redirect = await I.waitForResponse('POST', '/login')
        expect(redirect.status).to.equal(303)
        expect(await I.waitForResponse('GET', '/welcome')).to.include({ status: 200 })
        expect(readData(redirect)).to.be.oneOf(['', undefined])
        expect(await I.grabRequests('/login')).to.have.length(1)
      })

      test('matches a request by method, url, query, headers and body', async () => {
        const headers = { 'Content-Type': 'application/json', 'X-Token': 'abc' }
        await fetchFromPage('/api/echo?draft=1&page=2', { method: 'POST', headers, body: '{"theme":"dark","size":2}' })
        await I.waitForRequest('POST', '/api/echo')
        await I.waitForRequest('/api/*?page=2')
        await I.waitForRequest(site('/api/echo'))
        await I.waitForRequest('POST', /echo\?draft=\d/)
        const request = await I.waitForRequest({ method: ['PUT', 'POST'], url: '/api/echo', query: { draft: 1 }, headers: { 'x-token': 'abc' }, body: { theme: 'dark' } })
        expect(request.body).to.eql({ theme: 'dark', size: 2 })

        for (const args of [['GET', '/api/echo'], ['/api/echo?page=3'], ['/echo'], [{ url: '/api/echo', body: { theme: 'light' } }]]) {
          await I.dontSeeRequest(...args, 0.1)
        }
        await recorder.drain()
      })

      test('notices an unwanted request sent later', async () => {
        await sendLater('/api/user', 300)
        await I.dontSeeRequest('/api/user', 2)
        expect((await failure(recorder.drain())).message).to.include('expected request /api/user not to be sent within 2 sec')
      })

      test('lists an unexpected status of a response', async () => {
        await sendLater('/api/user')
        await I.seeResponse('/api/user', 201, 0.7)
        const err = await failure(recorder.drain())
        expect(err.message).to.include('expected response /api/user with status 201')
        expect(err.message).to.include(`GET ${site('/api/user')} 200`)
      })

      test('returns data of a response', async () => {
        await sendLater('/api/user')
        const { status, headers, data } = await I.waitForResponse('/api/user')
        expect(status).to.equal(200)
        expect(headers['content-type']).to.include('application/json')
        expect(data).to.eql({ name: 'jon' })
      })

      test('does not hang on a response of a page that was left', async () => {
        await fetchFromPage('/api/user')
        await browser.amOnPage(site('/welcome'))
        const response = await I.waitForResponse('/api/user', 200, 2)
        expect(response.status).to.equal(200)
        expect(readData(response)).to.be.deep.oneOf([{ name: 'jon' }, undefined])
      })

      test('grabs requests in the order they were sent', async () => {
        await fetchFromPage('/api/user')
        await fetchFromPage('/api/broken', { method: 'POST', body: 'text' })
        await I.waitForResponse('/api/broken')
        const requests = await I.grabRequests('/api/*')
        expect(requests.map(({ method, url, status }) => [method, url, status])).to.eql([
          ['GET', site('/api/user'), 200],
          ['POST', site('/api/broken'), 500],
        ])
        expect(requests[1].body).to.equal('text')
      })
    })

    describe('requests from the page', () => {
      test('sends JSON with cookies of the page', async () => {
        const { status, data } = await I.sendRequest('POST', '/api/echo', { theme: 'dark' })
        expect(status).to.equal(200)
        expect(data.method).to.equal('POST')
        expect(data.cookie).to.include('session=1')
        expect(data.type).to.include('application/json')
        expect(data.body).to.equal('{"theme":"dark"}')
        await I.waitForResponse('POST', '/api/echo', 200)
      })

      test('returns a response with an error status', async () => {
        expect(await I.sendRequest('GET', '/api/broken')).to.deep.include({ status: 500, data: { error: 'broken' } })
      })

      test('stops a request that is not answered in time', async () => {
        const startedAt = Date.now()
        const err = await failure(I.sendRequest('GET', '/api/hanging'))
        expect(err.message).to.equal('Request GET /api/hanging was not finished within 3 sec')
        // Obscura does not respond until the request is finished
        server.closeAllConnections()
        expect(await browser.executeScript(() => 'ready')).to.equal('ready')
        expect(Date.now() - startedAt).to.be.below(5000)
      })
    })

    describe('mocks', () => {
      test('answers with a status and JSON', async () => {
        await I.mockRequest('GET', '/api/user', 404, { error: 'mocked' })
        const { status, type, body } = await fetchFromPage('/api/user')
        expect({ status, body }).to.eql({ status: 404, body: '{"error":"mocked"}' })
        expect(type).to.include('application/json')
        expect(received).to.not.include('GET /api/user')
      })

      test('answers with text and headers', async () => {
        await I.mockRequest('/api/ping', 'pong ✓')
        await I.mockRequest({ url: '/api/xml', status: 201, headers: { 'Content-Type': 'text/xml' }, body: '<a/>' })
        expect(await fetchFromPage('/api/ping')).to.deep.include({ status: 200, body: 'pong ✓' })
        const { status, type, body } = await fetchFromPage('/api/xml')
        expect({ status, body }).to.eql({ status: 201, body: '<a/>' })
        expect(type).to.include('text/xml')
      })

      test('answers with several cookies', async () => {
        await I.mockRequest({ url: '/api/user', headers: { 'Set-Cookie': ['first=1; Path=/', 'second=2; Path=/'] }, body: 'mocked' })
        expect(await fetchFromPage('/api/user')).to.include({ status: 200, body: 'mocked' })
      })

      test('sets cookies of a mocked response', async () => {
        await I.mockRequest({ url: '/api/user', headers: { 'Set-Cookie': ['first=1; Path=/', 'second=2; Path=/'] }, body: 'mocked' })
        await fetchFromPage('/api/user')
        expect(await browser.executeScript(() => document.cookie)).to.include('first=1').and.include('second=2')
      })

      test('answers a cross-origin request', async () => {
        await I.mockRequest('GET', otherSite('/api/user'), { name: 'mocked' })
        expect(await fetchFromPage(otherSite('/api/user'))).to.deep.include({ status: 200, body: '{"name":"mocked"}' })
        expect(received).to.not.include('GET /api/user')
      })

      test('answers a cross-origin request that needs a preflight', async () => {
        await I.mockRequest('POST', '/api/user', 201, { id: 1 })
        const options = { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Token': 'abc' }, body: '{}' }
        expect(await fetchFromPage(otherSite('/api/user'), options)).to.deep.include({ status: 201, body: '{"id":1}' })
        expect(received).to.not.include('POST /api/user')
      })

      test('reports mocked requests', async () => {
        await I.mockRequest('POST', '/api/user', 201, { id: 1 })
        await fetchFromPage('/api/user', { method: 'POST', body: '{"name":"bob"}' })
        await I.waitForRequest({ method: 'POST', url: '/api/user', body: { name: 'bob' } })
        expect(await I.waitForResponse('POST', '/api/user', 201)).to.deep.include({ data: { id: 1 } })
        expect(await I.grabRequests('/api/user')).to.have.length(1)
      })

      test('uses the last added mock and lets other requests through', async () => {
        await I.mockRequest('/api/*', 503)
        await I.mockRequest('GET', '/api/user', { name: 'first' })
        await I.mockRequest('GET', '/api/user', { name: 'last' })
        expect(await fetchFromPage('/api/user')).to.include({ body: '{"name":"last"}' })
        expect(await fetchFromPage('/api/echo')).to.include({ status: 503 })
        expect(await fetchFromPage('/welcome')).to.include({ status: 200 })
      })

      test('blocks a request', async () => {
        await I.blockRequest('POST', '/api/user')
        expect(await fetchFromPage('/api/user', { method: 'POST' })).to.have.property('error')
        expect(await fetchFromPage('/api/user')).to.include({ status: 200 })
        await I.waitForRequest('POST', '/api/user')
        expect(received).to.not.include('POST /api/user')
      })

      test('mocks a page', async () => {
        await I.mockRequest({ url: '/mocked', headers: { 'Content-Type': 'text/html' }, body: '<html><body><p id="mocked">Mocked</p></body></html>' })
        await browser.amOnPage(site('/mocked'))
        expect(await browser.executeScript(() => document.getElementById('mocked').textContent)).to.equal('Mocked')
      })

      test('stops mocking', async () => {
        await I.mockRequest('/api/user', 503)
        await I.blockRequest('/api/echo')
        await I.stopMocking()
        expect(await fetchFromPage('/api/user')).to.include({ status: 200 })
        expect(await fetchFromPage('/api/echo')).to.include({ status: 200 })
        await I.mockRequest('/api/user', 404)
        expect(await fetchFromPage('/api/user')).to.include({ status: 404 })
      })

      test('does not keep mocks for the next test', async () => {
        await I.mockRequest('/api/user', 503)
        await endTest()
        await startTest()
        await browser.amOnPage(site('/'))
        expect(await fetchFromPage('/api/user')).to.include({ status: 200 })
      })
    })

    describe('pages', () => {
      test('reports and mocks requests of a new tab', async () => {
        await I.mockRequest('/api/echo', 503)
        await browser.openNewTab()
        await browser.amOnPage(site('/tab'))
        await I.waitForResponse('/api/tab', 404)
        expect(await fetchFromPage('/api/echo')).to.include({ status: 503 })
      })

      test('reports requests of a tab opened by the page', async () => {
        await sleep(300)
        await browser.click('Open tab')
        await I.waitForResponse('/api/tab', 404)
        expect(await I.grabRequests('/api/tab')).to.have.length(1)
      })

      test('reports and mocks requests of a session', async () => {
        await I.mockRequest('/api/echo', 503)
        const session = browser._session()
        const vars = await session.start('other', {})
        await session.loadVars(vars)
        await browser.amOnPage(site('/'))
        await fetchFromPage('/api/user?session=other')
        expect(await fetchFromPage('/api/echo')).to.include({ status: 503 })
        await session.restoreVars()
        await session.stop(vars)
        await I.waitForResponse('/api/user?session=other', 200)
      })

      test('reports every request once after several tests', async () => {
        for (let i = 0; i < 3; i++) {
          await I.mockRequest('/api/echo', 503)
          await endTest()
          await startTest()
          await browser.amOnPage(site('/'))
        }
        received = []
        await fetchFromPage('/api/user')
        await I.waitForResponse('/api/user')
        expect(await I.grabRequests('/api/user')).to.have.length(1)
        expect(received.filter(line => line.includes('/api/'))).to.eql(['GET /api/user'])
      })
    })

    const unknown = skip.filter(title => !titles.includes(title))
    if (unknown.length) throw new Error(`No such tests to skip: ${unknown.join(', ')}`)
  })
}
