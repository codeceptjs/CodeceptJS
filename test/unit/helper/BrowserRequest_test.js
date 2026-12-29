import { expect } from 'chai'
import BrowserRequest from '../../../lib/helper/BrowserRequest.js'
import { JSONResponse } from '../../../lib/helper/JSONResponse.js'
import AssertionFailedError from '../../../lib/assert/error.js'
import { secret } from '../../../lib/secret.js'
import recorder from '../../../lib/recorder.js'
import Step from '../../../lib/step/base.js'
import store from '../../../lib/store.js'

const SITE = 'http://localhost'

class FakeBrowser {
  constructor() {
    this.interceptions = []
    this.currentUrl = `${SITE}/`
    this.lastId = 0
  }

  _trackRequests(pageRequests) {
    this._pageRequests = pageRequests
  }

  async _interceptRequests(on) {
    this.interceptions.push(on)
  }

  send(method, path, { headers = {}, body } = {}) {
    const id = ++this.lastId
    this._pageRequests.sent(id, { method, url: new URL(path, SITE).href, headers, body })
    return id
  }

  answer(id, status, data = '', headers = {}) {
    this._pageRequests.answered(id, { status, statusText: '', headers, data: async () => data })
  }

  request(method, path, status, data) {
    this.answer(this.send(method, path), status, data)
  }

  ask(method, path, headers = {}) {
    return this._pageRequests.mockFor({ method, url: new URL(path, SITE).href, headers })
  }

  async grabCurrentUrl() {
    return this.currentUrl
  }

  async executeScript(fn, arg) {
    const fetch = async (url, { signal, ...options }) => {
      this.fetched = { url, ...options }
      this.fetchSignal = signal
      if (this.hangs) return new Promise(() => {})
      if (this.networkError) throw new TypeError(this.networkError)
      return new Response('{"id":1}', { status: 201, headers: { 'X-Total': '1' } })
    }
    return new Function('fetch', `return (${fn})`)(fetch)(arg)
  }
}

class FakeNativeBrowser extends FakeBrowser {
  async waitForRequest(...args) {
    return { native: this.constructor.name, args }
  }

  async waitForResponse(...args) {
    return { native: this.constructor.name, args }
  }
}

function connect(helpers, config) {
  class ConnectedBrowserRequest extends BrowserRequest {
    get helpers() {
      return { ...helpers, BrowserRequest: this }
    }
  }
  return new ConnectedBrowserRequest(config)
}

const sleep = sec => new Promise(resolve => setTimeout(resolve, sec * 1000))
const failure = promise => promise.then(
  () => expect.fail('expected to fail'),
  err => err,
)

describe('BrowserRequest', () => {
  let browser
  let I

  const start = async (config = { timeout: 0.02 }) => {
    browser = new FakeBrowser()
    I = connect({ Fake: browser }, config)
    await I._init()
    I._before()
  }

  const step = (helperMethod, helper = browser) => I._beforeStep({ helper, helperMethod })
  const failureOfNextStep = async () => failure((async () => step('see'))())

  beforeEach(() => {
    recorder.start()
    return start()
  })

  afterEach(async () => {
    store.currentStep = null
    await I._after()
    recorder.reset()
    recorder.stop()
    expect(I.pageRequests.checks.size).to.equal(0)
  })

  describe('connection to a browser helper', () => {
    it('finds the first helper that can observe requests', async () => {
      const second = new FakeBrowser()
      I = connect({ FileSystem: {}, First: browser, Second: second })
      await I._init()
      expect(I.browser).to.equal(browser)
      expect(second._pageRequests).to.equal(undefined)
    })

    it('uses the configured helper', async () => {
      const second = new FakeBrowser()
      I = connect({ First: browser, Second: second }, { helper: 'Second' })
      await I._init()
      expect(I.browser).to.equal(second)
    })

    it('fails when no helper can observe requests', async () => {
      const err = await failure(connect({ FileSystem: {} })._init())
      expect(err.message).to.include('BrowserRequest requires a browser helper').and.include('Enabled helpers: FileSystem, BrowserRequest')
    })

    it('fails when the configured helper is not enabled', async () => {
      const err = await failure(connect({ First: browser }, { helper: 'Playwright' })._init())
      expect(err.message).to.include("helper Playwright is not enabled or can't observe requests")
    })

    it('fails in every method when requests are not available', async () => {
      browser._pageRequests.unavailable = 'WebDriver BiDi is not enabled'
      const calls = [
        I.seeRequest('/a'),
        I.dontSeeRequest('/a'),
        I.seeResponse('/a'),
        I.dontSeeResponse('/a'),
        I.waitForRequest('/a'),
        I.waitForResponse('/a'),
        I.grabRequests('/a'),
        I.sendRequest('GET', '/a'),
        I.mockRequest('/a', 200),
        I.blockRequest('/a'),
      ]
      for (const call of calls) expect((await failure(call)).message).to.equal('WebDriver BiDi is not enabled')
    })

    for (const order of ['before', 'after']) {
      it(`replaces methods of the browser helper enabled ${order} it`, async () => {
        browser = new FakeNativeBrowser()
        I = connect({ Fake: browser }, { timeout: 0.02 })
        await I._init()
        await I._init()
        const actor = order === 'after' ? I : browser
        browser.send('POST', '/api/user')
        browser.request('GET', '/api/user', 200, '{"id":1}')

        expect(await actor.waitForRequest('GET', '/api/user')).to.include({ method: 'GET', url: `${SITE}/api/user` })
        expect(await actor.waitForResponse('/api/user', 200)).to.deep.include({ status: 200, data: { id: 1 } })

        const predicate = () => true
        expect(await actor.waitForRequest(predicate, 2)).to.eql({ native: 'FakeNativeBrowser', args: [predicate, 2] })
        expect(await actor.waitForResponse(predicate)).to.eql({ native: 'FakeNativeBrowser', args: [predicate] })
      })
    }

    it('does not add wait methods to a browser helper without them', () => {
      expect(browser.waitForRequest).to.equal(undefined)
    })
  })

  describe('arguments', () => {
    const seen = async (...args) => {
      const requests = await I.grabRequests(...args)
      return requests.map(({ method, url }) => `${method} ${url.replace(SITE, '')}`)
    }

    beforeEach(() => {
      browser.send('GET', '/api/users/1?page=2&sort=first+name#top')
      browser.send('POST', '/api/users', { body: '{"name":"jon","tags":["a"],"id":5}', headers: { 'X-Token': 'abc' } })
      browser.send('GET', 'https://cdn.site.com/lib/.hidden/app.js')
    })

    it('matches any method when only a url is given', async () => {
      expect(await seen('/api/users')).to.eql(['POST /api/users'])
      expect(await seen('/api/**')).to.have.length(2)
    })

    it('recognizes methods in any case and *', async () => {
      expect(await seen('post', '/api/**')).to.eql(['POST /api/users'])
      expect(await seen('GET', '/api/**')).to.eql(['GET /api/users/1?page=2&sort=first+name#top'])
      expect(await seen('*', '/api/**')).to.have.length(2)
      expect(await seen('DELETE', '/api/**')).to.eql([])
    })

    it('matches a path on any host and other globs against the full url', async () => {
      expect(await seen('/lib/**')).to.eql(['GET https://cdn.site.com/lib/.hidden/app.js'])
      expect(await seen('https://cdn.site.com/**/*.js')).to.have.length(1)
      expect(await seen('**/users/*')).to.have.length(1)
      expect(await seen('/users/*')).to.eql([])
      expect(await seen('http://localhost/api/users')).to.eql(['POST /api/users'])
    })

    it('compares only the listed query parameters', async () => {
      expect(await seen('/api/users/1')).to.have.length(1)
      expect(await seen('/api/users/1?page=2')).to.have.length(1)
      expect(await seen('/api/users/1?sort=first name&page=2')).to.have.length(1)
      expect(await seen('/api/users/1?page=3')).to.eql([])
      expect(await seen('/api/users/1?limit=2')).to.eql([])
    })

    it('reads the query of an object as the query of a url', async () => {
      browser.send('GET', '/api/ids?id=1&id=2&next=%2Fhome')
      expect(await seen({ query: { sort: 'first name' } })).to.have.length(1)
      expect(await seen({ url: '/api/ids', query: { id: 2, next: '/home' } })).to.have.length(1)
      expect(await seen({ url: '/api/ids?id=1', query: { id: 2 } })).to.have.length(1)
      expect(await seen({ url: '/api/ids?id=1', query: { id: 3 } })).to.eql([])
      expect(await seen({ url: /ids/, query: { id: 3 } })).to.eql([])
    })

    it('compares a glob with the encoded and the decoded address', async () => {
      browser.send('GET', '/files/my file.txt')
      browser.send('GET', '/файли/звіт')
      browser.send('GET', '/100%/items[1]')
      expect(await seen('/files/my file.txt')).to.have.length(1)
      expect(await seen('/files/my%20file.txt')).to.have.length(1)
      expect(await seen('/файли/*')).to.have.length(1)
      expect(await seen(`${SITE}/файли/звіт`)).to.have.length(1)
      expect(await seen('/100%/items\\[1\\]')).to.have.length(1)
    })

    it('compares secrets by their values', async () => {
      browser.send('POST', '/login?key=k1', { headers: { 'X-Key': 'h1' }, body: '{"user":{"password":"p1","pin":12},"token":"t1"}' })
      const login = (password, key = 'k1') => ({
        url: '/login',
        query: { key: secret(key) },
        headers: { 'X-Key': secret('h1') },
        body: { user: { password: secret(password), pin: secret(12) }, token: secret('t1') },
      })
      expect(await seen(login('p1'))).to.have.length(1)
      expect(await seen(login('p2'))).to.eql([])
      expect(await seen(login('p1', 'k2'))).to.eql([])
      expect(await seen({ body: secret({ token: 't1' }, 'token') })).to.have.length(1)
    })

    it('tests a RegExp against the full url', async () => {
      const pattern = /users\/\d+\?page=2/g
      expect(await seen(pattern)).to.have.length(1)
      expect(await seen(pattern)).to.have.length(1)
      expect(await seen('POST', pattern)).to.eql([])
    })

    it('matches by an object', async () => {
      expect(await seen({ url: '/api/**' })).to.have.length(2)
      expect(await seen({ method: ['post', 'PUT'] })).to.eql(['POST /api/users'])
      expect(await seen({ url: '/api/**', query: { page: 2 } })).to.eql(['GET /api/users/1?page=2&sort=first+name#top'])
      expect(await seen({ url: /users/, body: { name: 'jon', tags: ['a'] } })).to.eql(['POST /api/users'])
      expect(await seen({ body: { name: 'bob' } })).to.eql([])
      expect(await seen({ headers: { 'x-token': 'abc' } })).to.eql(['POST /api/users'])
      expect(await seen({ headers: { 'x-token': 'other' } })).to.eql([])
    })

    it('reads the status and the time of a response', async () => {
      browser.request('GET', '/api/me', 404)
      for (const args of [['/api/me'], ['/api/me', 404], ['/api/me', 404, 0.01], ['GET', '/api/me', 404, 0.01], ['/api/me', null, 0.01], ['/api/me', 0.01], [{ url: '/api/me', status: [403, 404] }, 0.01], [{ url: '/api/me' }]]) {
        expect(await I.waitForResponse(...args)).to.include({ status: 404 })
      }
      for (const args of [['/api/me', 200], ['GET', '/api/me', 200, 0.01], [{ url: '/api/me', status: [200, 201] }, 0.01]]) {
        expect((await failure(I.waitForResponse(...args))).message).to.include('expected response')
      }
    })

    it('rejects wrong arguments', async () => {
      const rejects = async (call, message) => expect((await failure(call)).message).to.include(message)
      await rejects(I.seeRequest(), 'URL of the request is expected to be a string, RegExp or object, got undefined')
      await rejects(I.seeRequest('POST'), 'URL of the request is expected')
      await rejects(I.seeRequest('POST', 5), 'got 5')
      await rejects(I.waitForRequest(() => true), 'URL of the request is expected')
      await rejects(I.seeRequest('/api', 'soon'), 'Time in seconds is expected to be a number, got soon')
      await rejects(I.seeRequest({ path: '/api' }), "Can't match a request by path, use method, url, query, body, headers")
      await rejects(I.seeRequest({ url: '/api', status: 200 }), "Can't match a request by status")
      await rejects(I.seeRequest(new URL('http://localhost/api')), 'got an instance of URL')
      for (const url of [undefined, null, '', 5]) await rejects(I.blockRequest({ url }), `URL of the request is expected to be a string, RegExp or object, got ${url}`)
      for (const body of ['a=1', null, undefined, secret('a=1')]) await rejects(I.seeRequest({ url: '/api', body }), 'Body of the request is expected to be an object')
      for (const args of [['/api', '200'], ['GET', '/api', '200', 1], [{ url: '/api', status: '200' }], [{ url: '/api', status: [200, '201'] }], [{ url: '/api', status: null }], [{ url: '/api', status: [] }]]) {
        await rejects(I.dontSeeResponse(...args), 'Status of the response is expected to be a number or an array of numbers, got')
      }
    })
  })

  describe('window of a check', () => {
    it('starts with the last action of the browser helper', async () => {
      step('amOnPage')
      browser.send('GET', '/old')
      step('click')
      browser.send('GET', '/new')
      for (const name of ['see', 'dontSeeElement', 'grabTextFrom', 'waitForText']) step(name)
      step('sendPostRequest', {})

      await I.waitForRequest('/new')
      await I.dontSeeRequest('/old', 0)
      await failure(I.waitForRequest('/old'))
      expect(await I.grabRequests('/old')).to.have.length(1)
    })

    it('ignores a late response to a request sent before the last action', async () => {
      const id = browser.send('GET', '/old')
      step('click')
      const response = failure(I.waitForResponse('/old'))
      browser.answer(id, 200)
      expect((await response).message).to.include('Requests sent: none')
    })

    it('is the whole test when there are no steps', async () => {
      browser.send('GET', '/first')
      browser.send('GET', '/second')
      await I.waitForRequest('/first')
    })

    it('does not include requests of the previous test', async () => {
      const id = browser.send('GET', '/api')
      await I._after()
      I._before()
      browser.answer(id, 200)
      expect(await I.grabRequests('/api')).to.eql([])
    })
  })

  describe('checks in background', () => {
    it('sees a request that was already sent', async () => {
      browser.send('POST', '/api')
      await I.seeRequest('POST', '/api', 0)
      await recorder.drain()
    })

    it('sees a request that is sent later', async () => {
      await I.seeRequest('POST', '/api', 1)
      step('see')
      browser.send('POST', '/api')
      await recorder.drain()
      step('see')
    })

    it('fails the next steps when the request was not sent in time', async () => {
      await I.seeRequest('POST', '/api', 0.01)
      step('see')
      await sleep(0.02)
      const err = await failureOfNextStep()
      expect(err).to.be.instanceOf(AssertionFailedError)
      expect(err.message).to.include('expected request POST /api to be sent within 0.01 sec')
      expect(await failureOfNextStep()).to.equal(err)
    })

    it('fails the end of the test when the request was not sent in time', async () => {
      await I.seeRequest('/other', 0.01)
      browser.send('GET', '/other')
      await I.seeRequest('POST', '/api', 0.01)
      expect((await failure(recorder.drain())).message).to.include('expected request POST /api to be sent')
    })

    it('fails the end of the test without waiting for other checks', async () => {
      const startedAt = Date.now()
      await I.seeRequest('/slow', 5)
      await I.seeRequest('/api', 0.05)
      await I.dontSeeRequest('/other', 5)
      expect((await failure(recorder.drain())).message).to.include('expected request /api to be sent within 0.05 sec')
      expect(Date.now() - startedAt).to.be.below(1000)
    })

    it('sees a response only with the expected status', async () => {
      const id = browser.send('GET', '/api')
      await I.seeResponse('/api', 200, 1)
      browser.answer(id, 200)
      await recorder.drain()

      await I.seeResponse('/api', 201)
      expect((await failure(recorder.drain())).message).to.include('expected response /api with status 201 to be received within 0.02 sec')
    })

    it('does not see a request', async () => {
      await I.dontSeeRequest('/api', 0.01)
      await recorder.drain()
      step('see')
    })

    it('fails at once when an unwanted request was already sent', async () => {
      browser.request('GET', '/api', 500)
      expect((await failure(I.dontSeeRequest('/api'))).message).to.include('expected request /api not to be sent within 1 sec')
      expect((await failure(I.dontSeeResponse('/api', 500))).message).to.include('expected response /api with status 500 not to be received within 1 sec')
      await recorder.drain()
      step('see')
    })

    it('fails later when an unwanted request is sent', async () => {
      await I.dontSeeRequest('/api')
      browser.send('GET', '/api')
      expect((await failureOfNextStep()).message).to.include('expected request /api not to be sent within 1 sec')
    })

    it('fails later when an unwanted response is received', async () => {
      const id = browser.send('GET', '/api')
      await I.dontSeeResponse('/api', 500)
      browser.answer(id, 500)
      expect((await failure(recorder.drain())).message).to.include('not to be received')
    })

    for (const hook of ['_failed', '_passed', '_before', '_after', '_afterSuite']) {
      it(`are dropped by ${hook}`, async () => {
        await I.seeRequest('/api', 0.01)
        await I.dontSeeRequest('/other', 0.01)
        await I[hook]({})
        expect(I.pageRequests.checks.size).to.equal(0)
        await sleep(0.02)
        step('see')
        await recorder.drain()
      })
    }

    it('does not fail the next step with an error of a blocking method', async () => {
      await failure(I.waitForRequest('/api'))
      step('see')
      await recorder.drain()
    })
  })

  describe('errors', () => {
    const currentStep = { args: [], toCode: () => 'I.seeRequest("POST", "/api/settings", 0.01)', line: () => 'at Test.<anonymous> (./settings_test.js:12:5)' }

    it('names the step and lists requests, the similar ones first', async () => {
      browser.request('GET', '/api/user', 200)
      browser._pageRequests.failed(browser.send('GET', '/api/ads'), 'net::ERR_FAILED')
      browser.send('PUT', '/api/settings')
      browser.request('POST', '/api/settings?draft=1', 500)
      store.currentStep = currentStep
      await I.seeResponse('POST', '/api/settings', 200, 0.01)
      expect((await failure(recorder.drain())).message).to.equal(
        [
          'expected response POST /api/settings with status 200 to be received within 0.01 sec',
          '  I.seeRequest("POST", "/api/settings", 0.01) at Test.<anonymous> (./settings_test.js:12:5)',
          'Requests sent:',
          '  POST http://localhost/api/settings?draft=1 500',
          '  GET http://localhost/api/user 200',
          '  GET http://localhost/api/ads (failed: net::ERR_FAILED)',
          '  PUT http://localhost/api/settings (no response)',
        ].join('\n'),
      )
    })

    it('tells that nothing was sent', async () => {
      const err = await failure(I.waitForRequest('/api'))
      expect(err.message).to.equal('expected request /api to be sent within 0.02 sec\nRequests sent: none')
    })

    it('does not show bodies of requests and values of secrets', async () => {
      browser.send('POST', '/api', { body: '{"password":"real"}' })
      browser.send('GET', '/user')
      const description = { url: '/api', headers: { 'X-Token': secret('hidden') }, body: { theme: 'dark', user: { password: secret('hidden') } } }
      const step = new Step('waitForRequest')
      step.setArguments([description])
      store.currentStep = step
      const err = await failure(I.waitForRequest(description))
      expect(err.message).to.include('expected request /api with body {"theme":"dark","user":{"password":"*****"}}, headers {"X-Token":"*****"} to be sent')
      expect(err.message).to.include('I.waitForRequest({"url":"/api",')
      expect(err.message).to.include('POST http://localhost/api (no response)\n  GET http://localhost/user (no response)')
      expect(err.message).to.not.include('real').and.not.include('hidden')
    })

    it('limits the list of requests', async () => {
      for (let i = 0; i < 25; i++) browser.send('GET', `/${i}`)
      const { message } = await failure(I.waitForRequest('/api'))
      expect(message).to.include('/19 (no response)\n  and 5 more')
    })

    it('starts with the custom message of the step', async () => {
      store.currentStep = { ...currentStep, customMessage: 'Settings are not saved' }
      await I.seeRequest('/api', 0)
      expect((await failure(recorder.drain())).message).to.match(/^Settings are not saved\n\nexpected request/)
    })
  })

  describe('blocking methods', () => {
    it('return a request sent later', async () => {
      const request = I.waitForRequest('POST', '/api', 1)
      browser.send('POST', '/api', { headers: { 'Content-Type': 'application/json' }, body: '{"a":1}' })
      expect(await request).to.eql({ method: 'POST', url: `${SITE}/api`, headers: { 'content-type': 'application/json' }, body: { a: 1 } })
    })

    it('return a response with parsed data', async () => {
      const response = I.waitForResponse('/api', 1)
      browser.answer(browser.send('GET', '/api'), 200, Buffer.from('[1]'), { 'X-Total': 1 })
      expect(await response).to.eql({ status: 200, statusText: '', headers: { 'x-total': '1' }, data: [1] })
    })

    it('return text when data is not JSON', async () => {
      browser.request('GET', '/api', 200, '<p>hi</p>')
      expect((await I.waitForResponse('/api')).data).to.equal('<p>hi</p>')
    })

    it('fail on reading data when the body is gone', async () => {
      const id = browser.send('GET', '/api')
      browser._pageRequests.answered(id, {
        status: 200,
        headers: {},
        data: async () => {
          throw new Error('No resource with given identifier found')
        },
      })
      const response = await I.waitForResponse('/api')
      expect(response.status).to.equal(200)
      expect(() => response.data).to.throw(`Body of the response 200 to GET ${SITE}/api is not available: No resource with given identifier found`)
      expect(JSON.stringify(response)).to.equal('{"status":200,"statusText":"","headers":{}}')
    })

    it('do not hang when the body is never received', async () => {
      const signals = []
      const data = signal => {
        signals.push(signal)
        return new Promise(() => {})
      }
      browser._pageRequests.answered(browser.send('GET', '/api'), { status: 200, data })
      const response = await I.waitForResponse('/api', 200, 0.01)
      expect(response.status).to.equal(200)
      expect(() => response.data).to.throw('not received within 0.01 sec')

      const unfinished = I.waitForResponse('/api', 200, 60)
      await sleep(0.01)
      expect(signals.map(({ aborted }) => aborted)).to.eql([true, false])
      await I._after()
      expect(signals[1].aborted).to.equal(true)
      const { data: leftover } = Object.getOwnPropertyDescriptors(await unfinished)
      expect(leftover.get).to.throw('the test has ended')
      expect(I.timeLimits.size).to.equal(0)
    })

    it('grab requests of the whole test', async () => {
      browser.request('GET', '/api/user', 200)
      step('click')
      browser.send('POST', '/api/user', { body: 'a=1' })
      expect(await I.grabRequests('/api/*')).to.eql([
        { method: 'GET', url: `${SITE}/api/user`, headers: {}, body: undefined, status: 200 },
        { method: 'POST', url: `${SITE}/api/user`, headers: {}, body: 'a=1', status: undefined },
      ])
    })

    it('keep every hop of a redirect that is reported with the same id', async () => {
      const pageRequests = browser._pageRequests
      const response = (status, data) => ({ status, headers: {}, data: async () => data })
      pageRequests.sent('1', { method: 'POST', url: `${SITE}/login`, headers: {}, body: 'user=jon' })
      pageRequests.answered('1', response(303, ''))
      pageRequests.sent('1', { method: 'GET', url: `${SITE}/welcome`, headers: {} })
      pageRequests.answered('1', response(200, 'Welcome'))

      const requests = await I.grabRequests(/./)
      expect(requests.map(({ method, status }) => `${method} ${status}`)).to.eql(['POST 303', 'GET 200'])
      expect((await I.waitForResponse('POST', '/login')).data).to.equal('')
      expect((await I.waitForResponse('/welcome')).data).to.equal('Welcome')
    })

    it('ignore responses and errors of unknown requests', async () => {
      browser._pageRequests.answered('unknown', { status: 200, headers: {}, data: async () => '' })
      browser._pageRequests.failed('unknown', 'net::ERR_ABORTED')
      expect(await I.grabRequests(/./)).to.eql([])
    })

    it('ignore preflight requests and data urls', async () => {
      browser.send('OPTIONS', '/api', { headers: { 'Access-Control-Request-Method': 'POST' } })
      browser.send('GET', 'data:text/plain,hi')
      browser.send('OPTIONS', '/api')
      expect(await I.grabRequests('*', /./)).to.have.length(1)
    })
  })

  describe('sendRequest', () => {
    it('sends JSON from the page', async () => {
      const response = await I.sendRequest('post', '/api', { user: 'jon', password: secret('123') }, { 'X-Token': secret('abc') })
      expect(browser.fetched).to.eql({
        url: '/api',
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-token': 'abc' },
        body: '{"user":"jon","password":"123"}',
      })
      expect(response).to.eql({ status: 201, statusText: '', headers: { 'content-type': 'text/plain;charset=UTF-8', 'x-total': '1' }, data: { id: 1 } })
    })

    it('sends text as is and keeps the given content type', async () => {
      await I.sendRequest('POST', '/api', 'a=1', { 'Content-Type': 'application/x-www-form-urlencoded' })
      expect(browser.fetched).to.deep.include({ body: 'a=1', headers: { 'content-type': 'application/x-www-form-urlencoded' } })
      await I.sendRequest('POST', '/api', [1], { 'Content-Type': 'application/vnd.api+json' })
      expect(browser.fetched).to.deep.include({ body: '[1]', headers: { 'content-type': 'application/vnd.api+json' } })
    })

    it('fails when a relative url is sent without an open page', async () => {
      browser.currentUrl = 'about:blank'
      expect((await failure(I.sendRequest('GET', '/api'))).message).to.include("Can't send a request to the relative URL /api").and.include('about:blank')
      await I.sendRequest('GET', 'http://localhost/api')
    })

    it('fails when the request is not sent', async () => {
      browser.networkError = 'Failed to fetch'
      expect((await failure(I.sendRequest('GET', '/api'))).message).to.equal('Request GET /api was not sent: TypeError: Failed to fetch')
      expect((await failure(I.sendRequest('/api'))).message).to.include('sendRequest expects a method and a URL')
    })

    it('fails when the request is not finished in time', async () => {
      browser.hangs = true
      expect((await failure(I.sendRequest('GET', '/api'))).message).to.equal('Request GET /api was not finished within 0.02 sec')
      expect(I.timeLimits.size).to.equal(0)
      await sleep(0.15)
      expect(browser.fetchSignal.aborted).to.equal(true)
    })
  })

  describe('onResponse', () => {
    it('gets responses of waitForResponse and sendRequest', async () => {
      const responses = []
      await start({ timeout: 0.02, onResponse: async response => responses.push(response.status) })
      browser.request('GET', '/api', 200)
      await I.seeResponse('/api')
      await I.waitForResponse('/api')
      await I.sendRequest('GET', '/api')
      expect(responses).to.eql([200, 201])
    })

    it('connects JSONResponse', async () => {
      class ConnectedJSONResponse extends JSONResponse {
        get helpers() {
          return { BrowserRequest: I }
        }
      }
      const json = new ConnectedJSONResponse({ requestHelper: 'BrowserRequest' })
      json._beforeSuite()
      json._before()

      browser.request('GET', '/api', 200, '{"user":{"name":"jon"}}')
      await I.waitForResponse('/api')
      json.seeResponseCodeIs(200)
      json.seeResponseContainsJson({ user: { name: 'jon' } })

      await I.sendRequest('GET', '/api')
      json.seeResponseCodeIs(201)
      json.seeResponseEquals({ id: 1 })
    })
  })

  describe('mocks', () => {
    it('answer with a status and a body', async () => {
      await I.mockRequest('/ping', 204)
      await I.mockRequest('GET', '/users', [{ id: 1 }])
      await I.mockRequest('GET', '/users/1', 404, { error: 'x' })
      await I.mockRequest('/text', 'pong')
      await I.mockRequest({ method: 'GET', url: '/html', query: { a: 1 }, status: 201, headers: { 'Content-Type': 'text/html' }, body: '<p>' })

      expect(browser.ask('GET', '/ping')).to.eql({ status: 204, headers: {}, body: '' })
      expect(browser.ask('GET', '/users')).to.eql({ status: 200, headers: { 'content-type': 'application/json' }, body: '[{"id":1}]' })
      expect(browser.ask('GET', '/users/1')).to.eql({ status: 404, headers: { 'content-type': 'application/json' }, body: '{"error":"x"}' })
      expect(browser.ask('GET', '/text')).to.eql({ status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' }, body: 'pong' })
      expect(browser.ask('GET', '/html?a=1')).to.eql({ status: 201, headers: { 'content-type': 'text/html' }, body: '<p>' })
      expect(browser.ask('GET', '/html')).to.equal(null)
      expect(browser.ask('POST', '/users')).to.equal(null)
    })

    it('send secrets and several cookies', async () => {
      await I.mockRequest({ url: '/login', headers: { 'Set-Cookie': ['a=1', 'b=2'], 'X-Token': secret('t1') }, body: { user: { password: secret('p1') } } })
      expect(browser.ask('GET', '/login')).to.deep.include({ headers: { 'content-type': 'application/json', 'set-cookie': ['a=1', 'b=2'], 'x-token': 't1' }, body: '{"user":{"password":"p1"}}' })
    })

    it('are rejected when a browser can not send them', async () => {
      const rejects = async (args, message) => expect((await failure(I.mockRequest(...args))).message).to.include(message)
      for (const status of [0, 5, 199, 600, 200.5]) await rejects(['/api', status], `Status of a mocked response is expected to be a number from 200 to 599, got ${status}`)
      await rejects(['/api', '404', {}], 'got "404"')
      await rejects([{ url: '/api', status: '404' }], 'got "404"')
      await rejects([{ url: '/api', headers: { 'X Name': 'a' } }], 'Header name must be a valid HTTP token ["X Name"]')
      await rejects([{ url: '/api', headers: { 'X-Name': 'a\nb' } }], 'Invalid character in header content ["X-Name"]')
      const circular = {}
      circular.self = circular
      await rejects(['/api', circular], 'circular')
      expect(browser.interceptions).to.eql([])

      await I.mockRequest({ url: '/api', headers: { 'X-Name': 'Їжак' } })
      expect(browser.ask('GET', '/api').headers).to.eql({ 'x-name': 'Їжак' })
    })

    it('use the last added one', async () => {
      await I.mockRequest('/api/**', 200)
      await I.blockRequest('POST', '/api/user')
      expect(browser.ask('GET', '/api/user').status).to.equal(200)
      expect(browser.ask('POST', '/api/user')).to.eql({ abort: true })
      await I.mockRequest('/api/user', 503)
      expect(browser.ask('POST', '/api/user').status).to.equal(503)
    })

    it('allow the origin of a cross-origin request', async () => {
      const origin = 'http://localhost:3000'
      await I.mockRequest('POST', '/api', { ok: true })
      expect(browser.ask('POST', '/api', { Origin: origin }).headers).to.include({ 'access-control-allow-origin': origin })

      const preflight = browser.ask('OPTIONS', '/api', { Origin: origin, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' })
      expect(preflight.status).to.equal(204)
      expect(preflight.headers).to.include({ 'access-control-allow-origin': origin, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type' })

      await I.mockRequest({ url: '/api', headers: { 'Access-Control-Allow-Origin': '*' } })
      expect(browser.ask('POST', '/api', { Origin: origin }).headers).to.eql({ 'access-control-allow-origin': '*' })
    })

    it('turn interception on and off once', async () => {
      await I.stopMocking()
      expect(browser.interceptions).to.eql([])
      await I.mockRequest('/a', 200)
      await I.blockRequest('/b')
      expect(browser.interceptions).to.eql([true])
      await I.stopMocking()
      expect(browser.interceptions).to.eql([true, false])
      expect(browser.ask('GET', '/a')).to.equal(null)
    })

    it('are removed after the test', async () => {
      await I.mockRequest('/a', 200)
      await I._after()
      expect(browser.interceptions).to.eql([true, false])
      expect(browser.ask('GET', '/a')).to.equal(null)
    })
  })
})
