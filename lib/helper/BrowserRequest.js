import Helper from '@codeceptjs/helper'
import { validateHeaderName, validateHeaderValue } from 'node:http'
import { minimatch } from 'minimatch'

import AssertionFailedError from '../assert/error.js'
import Secret from '../secret.js'
import recorder from '../recorder.js'
import store from '../store.js'
import { decodeUrl } from '../utils.js'
import { Headers } from './network/cassette.js'
import { allRequestPostDataValuePairsMatchExtreme, parsePostData } from './network/utils.js'

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE', 'CONNECT', '*']
const MAX_LISTED_REQUESTS = 20
const POLL_INTERVAL = 10

const revealSecret = (key, value) => (value instanceof Secret ? value.toString() : value)
const maskSecret = (key, value) => (value instanceof Secret ? value.getMasked() : value)

class UrlPattern {
  constructor(source, query) {
    this.source = source
    this.query = [...new URLSearchParams(query ?? '')]
    if (typeof source !== 'string') return
    const [glob, ...rest] = source.split('?')
    this.glob = glob
    this.query.push(...new URLSearchParams(rest.join('?')))
  }

  matches(url) {
    if (this.source instanceof RegExp && url.search(this.source) === -1) return false
    if (!URL.canParse(url)) return false
    const { href, pathname, searchParams } = new URL(url)
    if (!this.query.every(([name, value]) => searchParams.getAll(name).includes(value))) return false
    if (this.glob === undefined) return true
    const address = this.glob.startsWith('/') ? pathname : href.split(/[?#]/)[0]
    return [address, decodeUrl(address)].some(path => minimatch(path, this.glob, { dot: true }))
  }
}

class RequestPattern {
  static keys = ['method', 'url', 'query', 'body', 'headers']
  static subject = 'request'
  static outcome = 'sent'

  static parse(args) {
    const rest = [...args]
    const target = {}
    if (METHODS.includes(String(rest[0]).toUpperCase())) target.method = rest.shift()
    const url = rest.shift()
    const isDescription = url && typeof url === 'object' && !(url instanceof RegExp) && !(url instanceof URL)
    return [{ ...target, ...(isDescription ? url : { url }) }, ...rest]
  }

  constructor(target) {
    const { keys, subject } = this.constructor
    const { method, url, query, headers, body } = target
    const unknown = Object.keys(target).filter(key => !keys.includes(key))
    if (unknown.length) throw new Error(`Can't match a ${subject} by ${unknown.join(', ')}, use ${keys.join(', ')}`)
    if ('url' in target && !(url instanceof RegExp || (url && typeof url === 'string'))) {
      throw new Error(`URL of the request is expected to be a string, RegExp or object, got ${url instanceof URL ? 'an instance of URL' : url}`)
    }
    if ('body' in target && (!body || typeof body !== 'object' || body instanceof Secret)) throw new Error(`Body of the request is expected to be an object, got ${maskSecret('', body)}`)

    this.target = target
    this.methods = [method || '*'].flat().map(name => name.toUpperCase())
    this.url = new UrlPattern(url, query)
    this.headers = Object.entries(headers || {})
    // JSON has no keys with undefined, which match any value
    this.body = body && { ...body, ...JSON.parse(JSON.stringify(body, revealSecret)) }
  }

  matchesAddress({ method, url }) {
    return (this.methods.includes('*') || this.methods.includes(method)) && this.url.matches(url)
  }

  matches(request) {
    if (!this.matchesAddress(request)) return false
    if (this.body && allRequestPostDataValuePairsMatchExtreme(request.body, this.body) !== true) return false
    return this.headers.every(([name, value]) => request.headers[name.toLowerCase()] === String(value))
  }

  toString() {
    const { target } = this
    const { subject, keys } = this.constructor
    const parts = [subject]
    if (!this.methods.includes('*')) parts.push(this.methods.join('|'))
    if (target.url) parts.push(target.url)
    const details = keys.filter(key => !['method', 'url'].includes(key) && target[key] !== undefined).map(key => `${key} ${JSON.stringify(target[key], maskSecret)}`)
    if (details.length) parts.push(`with ${details.join(', ')}`)
    return parts.join(' ')
  }
}

class ResponsePattern extends RequestPattern {
  static keys = [...RequestPattern.keys, 'status']
  static subject = 'response'
  static outcome = 'received'

  static parse(args) {
    const [target, ...rest] = super.parse(args)
    if (target.status === undefined && (rest.length > 1 || rest[0] >= 100)) target.status = rest.shift() ?? undefined
    return [target, ...rest]
  }

  constructor(target) {
    super(target)
    if (target.status === undefined) return
    this.statuses = [target.status].flat()
    if (!this.statuses.length || !this.statuses.every(Number.isInteger)) throw new Error(`Status of the response is expected to be a number or an array of numbers, got ${JSON.stringify(target.status)}`)
  }

  matches(request) {
    if (!request.response || !super.matches(request)) return false
    return !this.statuses || this.statuses.includes(request.response.status)
  }
}

class PageRequest {
  constructor({ method, url, headers, body }) {
    this.method = method.toUpperCase()
    this.url = url
    this.headers = Headers.toObject(headers)
    this.body = parsePostData(body)
    this.response = null
    this.error = null
  }

  get isPreflight() {
    return this.method === 'OPTIONS' && 'access-control-request-method' in this.headers
  }

  toString() {
    let outcome = '(no response)'
    if (this.error) outcome = `(failed: ${this.error})`
    if (this.response) outcome = this.response.status
    return `${this.method} ${this.url} ${outcome}`
  }
}

class Check {
  constructor(pattern, { negated, sec, observer }) {
    this.pattern = pattern
    this.negated = negated
    this.sec = sec
    this.observer = observer
    this.from = observer.actionStart
    this.step = store.currentStep
    this.inBackground = false
    this.isFinished = false
    this.error = null

    const { promise, resolve, reject } = Promise.withResolvers()
    this.result = promise
    this.resolve = resolve
    this.reject = reject
    promise.catch(() => {})

    observer.checks.add(this)
    this.timer = setTimeout(() => this.finish(), sec * 1000)
    const found = this.window.find(request => pattern.matches(request))
    if (found) this.finish(found)
  }

  get window() {
    return this.observer.requests.slice(this.from)
  }

  finish(request) {
    this.cancel()
    if (Boolean(request) !== this.negated) {
      this.resolve(request)
      return
    }
    this.error = this.createError()
    this.reject(this.error)
  }

  cancel() {
    clearTimeout(this.timer)
    this.isFinished = true
    this.observer.checks.delete(this)
  }

  createError() {
    const { step, sec, pattern } = this
    const params = {
      pattern,
      type: `${this.negated ? 'not ' : ''}to be ${pattern.constructor.outcome}`,
      sec,
      step: step ? `\n  ${this.stepCode} ${step.line()}`.trimEnd() : '',
      requests: this.listRequests(),
      customMessage: this.inBackground && step?.customMessage ? `${step.customMessage}\n\n` : '',
    }
    const err = new AssertionFailedError(params, '{{customMessage}}expected {{pattern}} {{type}} within {{sec}} sec{{step}}\nRequests sent:{{requests}}')
    err.showDiff = false
    err.message = err.cliMessage()
    return err
  }

  // A step masks secrets only in the first level of its arguments
  get stepCode() {
    const args = this.step.args.map(arg => (arg?.constructor === Object ? JSON.parse(JSON.stringify(arg, maskSecret)) : arg))
    return Object.assign(Object.create(this.step), { args }).toCode().trim()
  }

  listRequests() {
    const isSimilar = request => this.pattern.matchesAddress(request)
    const requests = this.window.sort((a, b) => isSimilar(b) - isSimilar(a))
    if (!requests.length) return ' none'
    const lines = requests.slice(0, MAX_LISTED_REQUESTS).map(String)
    if (requests.length > lines.length) lines.push(`and ${requests.length - lines.length} more`)
    return lines.map(line => `\n  ${line}`).join('')
  }
}

class Mock {
  constructor(target, response) {
    this.pattern = new RequestPattern(target)
    this.response = response && Mock.serialize(response)
  }

  // Browsers refuse a wrong response without a clear error, or never finish the request
  static serialize({ status, headers, body }) {
    if (!Number.isInteger(status) || status < 200 || status > 599) throw new Error(`Status of a mocked response is expected to be a number from 200 to 599, got ${JSON.stringify(status)}`)
    for (const { name, value } of Headers.toArray(headers)) {
      validateHeaderName(name)
      validateHeaderValue(name, Buffer.from(value).toString('latin1'))
    }
    const given = Headers.toObject(headers)
    if (body === undefined || body === null) return { status, headers: given, body: '' }
    if (typeof body === 'string') return { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...given }, body }
    return { status, headers: { 'content-type': 'application/json', ...given }, body: JSON.stringify(body, revealSecret) }
  }

  answer(request, isPreflight) {
    if (!this.response) return { abort: true }
    const headers = { ...this.response.headers }
    const { origin } = request.headers
    if (origin && !headers['access-control-allow-origin']) {
      headers['access-control-allow-origin'] = origin
      headers['access-control-allow-credentials'] = 'true'
    }
    if (isPreflight) {
      headers['access-control-allow-methods'] = request.method
      headers['access-control-allow-headers'] = request.headers['access-control-request-headers'] || '*'
      return { status: 204, headers, body: '' }
    }
    return { ...this.response, headers }
  }
}

class RequestObserver {
  constructor() {
    this.unavailable = null
    this.checks = new Set()
    this.mocks = []
    this.reset()
  }

  reset() {
    this.requests = []
    this.requestsById = new Map()
    this.actionStart = 0
  }

  startAction() {
    this.actionStart = this.requests.length
  }

  sent(id, details) {
    const request = new PageRequest(details)
    if (request.isPreflight || /^(data|blob):/.test(request.url)) return
    request.index = this.requests.push(request) - 1
    this.requestsById.set(id, request)
    this.notify(request)
  }

  answered(id, { status, statusText = '', headers, data }) {
    const request = this.requestsById.get(id)
    if (!request) return
    request.response = { status, statusText, headers: Headers.toObject(headers), data }
    this.notify(request)
  }

  failed(id, errorText) {
    const request = this.requestsById.get(id)
    if (request) request.error = errorText
  }

  notify(request) {
    for (const check of [...this.checks]) {
      if (request.index >= check.from && check.pattern.matches(request)) check.finish(request)
    }
  }

  answerFor(details) {
    const request = new PageRequest(details)
    const { isPreflight } = request
    if (isPreflight) request.method = request.headers['access-control-request-method'].toUpperCase()
    const mock = this.mocks.findLast(({ pattern }) => pattern.matches(request))
    return mock ? mock.answer(request, isPreflight) : null
  }
}

/**
 * Checks, waits for, sends and mocks HTTP requests of the page opened in the browser.
 *
 * It works with the browser helper that runs the test: Playwright, Puppeteer, WebDriver, or a helper of a CDP browser like Lightpanda.
 * Unlike REST and GraphQL helpers, which send requests from Node.js, it deals with the requests of the web page itself.
 *
 * ```js
 * I.click('Save');
 * I.seeRequest('POST', '/api/settings');
 * I.seeResponse('POST', '/api/settings', 200);
 * I.see('Saved');
 * ```
 *
 * ## Configuration
 *
 * Enable it together with a browser helper:
 *
 * ```js
 * // inside codecept.conf.js
 * helpers: {
 *   Playwright: {
 *     url: 'http://localhost',
 *   },
 *   BrowserRequest: {
 *     timeout: 5,
 *   },
 * }
 * ```
 *
 * * `timeout` (default: `5`) - time in seconds for `see*` and `waitFor*` methods, where each call can set its own time, and for `sendRequest`.
 * * `helper` - name of the browser helper to use. By default, the first helper that can observe requests.
 *
 * To check responses with [JSONResponse](/helpers/json-response) set this helper as its `requestHelper`:
 *
 * ```js
 * JSONResponse: {
 *   requestHelper: 'BrowserRequest',
 * }
 * ```
 *
 * Then `waitForResponse` and `sendRequest` pass their responses to JSONResponse:
 *
 * ```js
 * I.waitForResponse('/api/user');
 * I.seeResponseContainsJson({ name: 'jon' });
 * ```
 *
 * ## Matching Requests
 *
 * All methods start with the same arguments: an optional HTTP method and a URL. Without a method, requests with any method match.
 *
 * * `'/api/users/*'` - a [glob](https://github.com/isaacs/minimatch) that starts with `/` is compared to the path of a request to any host.
 * * `'https://api.site.com/**'` - other globs are compared to the full URL.
 * * `'/api/users?page=2'` - the request must have the parameter `page=2`, it may have others. When a glob has no `?`, the query string of the request is ignored.
 * * `'/files/my file.txt'` - a glob matches an encoded and a decoded address. `[` and `{` have a special meaning in globs, escape them with a backslash.
 * * `/(users|clients)$/` - a regular expression is tested against the full URL.
 *
 * To check more than that, replace the method and the URL with an object. All its keys are optional.
 * `query`, `headers` and `body` (of a JSON request) may list only a part of the actual values.
 * In `body` it can be a part of the top-level keys, nested objects are compared as a whole:
 *
 * ```js
 * I.seeRequest({
 *   method: ['POST', 'PUT'],
 *   url: '/api/settings',
 *   query: { draft: 1 },
 *   headers: { 'X-Requested-With': 'XMLHttpRequest' },
 *   body: { theme: 'dark' },
 * });
 * ```
 *
 * Methods that check responses also accept `status`: a number or an array of numbers.
 *
 * ## Checking And Waiting
 *
 * `see*`, `dontSee*` and `waitFor*` methods look for a request among those sent since the last action started, so call them right after the action.
 * An action is any step of the browser helper, except for `see*`, `dontSee*`, `grab*` and `wait*` steps.
 *
 * * `see*` methods do not block the test. When there is no matching request yet, the check continues in the background while the next steps run.
 *   If the request is not sent in time, the test fails before its next step. Checks that are still running at the end of a test or a hook are awaited.
 * * `waitFor*` methods block the test until the request is sent, and return it.
 * * `dontSee*` methods fail at once if there is a matching request. Otherwise, they also check in the background for 1 second.
 *
 * ```js
 * I.click('Save');
 * I.seeRequest('POST', '/api/settings', 10); // the next step starts immediately
 * I.fillField('Name', 'jon');
 *
 * I.click('Reload');
 * const { data } = await I.waitForResponse('/api/user'); // the next step starts when the response is received
 * ```
 *
 * Things to keep in mind:
 *
 * * `dontSee*` methods also notice requests caused by the next steps, if they are sent within the time of the check.
 * * `tryTo`, `hopeThat` and `retryTo` can't catch a failure of a background check, it fails the whole test. Use `waitFor*` methods inside them.
 * * Playwright and Puppeteer have their own `waitForRequest` and `waitForResponse`. This helper replaces them, but calls with a function are still passed to the browser helper.
 *   The replaced methods return plain objects, so change calls like `response.json()` to `response.data`.
 * * Checks cover requests of all browsers opened by `session()`.
 * * WebDriver requires `bidiProtocol`, which is enabled by default, and a browser and a grid that support it.
 * * Playwright, Puppeteer, Moli, Blood Browser and Obscura do not report the `cookie` header. Playwright may also leave out `set-cookie`.
 * * In Puppeteer, requests of a tab opened by the page are not noticed until the tab is loaded.
 * * Obscura can't mock requests, and reports them without headers and body.
 * * Kitesurf reports requests without body. The body of a response is empty after its page was left.
 *
 * ## Methods
 */
class BrowserRequest extends Helper {
  constructor(config = {}) {
    super(config)
    this._setConfig(config)
    this.observer = new RequestObserver()
    this.backgroundChecks = []
    this.queuedTask = null
    this.timeLimits = new Set()
    this.nativeMethods = {}
  }

  _validateConfig(config) {
    return { timeout: 5, ...config }
  }

  async _init() {
    if (this.browser) return
    const { helper } = this.options
    const browser = helper ? this.helpers[helper] : Object.values(this.helpers).find(({ _observeRequests }) => _observeRequests)
    if (!browser?._observeRequests) {
      const reason = helper ? `helper ${helper} is not enabled or can't observe requests` : 'no enabled helper can observe requests'
      throw new Error(`BrowserRequest requires a browser helper like Playwright, Puppeteer or WebDriver, but ${reason}. Enabled helpers: ${Object.keys(this.helpers).join(', ')}`)
    }
    this.browser = browser
    for (const name of ['waitForRequest', 'waitForResponse']) {
      if (!browser[name]) continue
      this.nativeMethods[name] = browser[name].bind(browser)
      browser[name] = (...args) => this[name](...args)
    }
    await browser._observeRequests(this.observer)
  }

  _before() {
    this._dropChecks()
    this.observer.reset()
  }

  _beforeStep(step) {
    this._throwFailedCheck()
    if (this._hasUnfinishedChecks()) this._queueChecks()
    if (step.helper === this.browser && !/^(see|dontSee|grab|wait)/.test(step.helperMethod)) this.observer.startAction()
  }

  _passed() {
    this._dropChecks()
  }

  _failed() {
    this._dropChecks()
  }

  async _after() {
    this._dropChecks()
    this.observer.reset()
    await this.stopMocking()
  }

  _afterSuite() {
    this._dropChecks()
  }

  /**
   * Checks that the page has sent a request since the last action, or sends it within the given time.
   * Does not block the test: if the request is not sent in time, the test fails before its next step or at its end.
   *
   * ```js
   * I.seeRequest('/api/user');
   * I.seeRequest('POST', '/api/settings');
   * I.seeRequest('POST', '/api/settings', 10); // within 10 seconds
   * I.seeRequest('GET', '/api/users/*');
   * I.seeRequest({ method: 'POST', url: '/api/settings', body: { theme: 'dark' } });
   * ```
   *
   * @param {string|RegExp|object} [method] HTTP method, can be omitted
   * @param {string|RegExp|object|number} [url] URL glob, regular expression, or an object that describes the request
   * @param {number} [sec] time in seconds, `timeout` from config by default
   */
  async seeRequest(method, url, sec) {
    this._checkInBackground(RequestPattern, arguments)
  }

  /**
   * Checks that the page has not sent a request since the last action, and does not send it within the given time.
   * Fails at once if the request was already sent. Otherwise, does not block the test:
   * if the request is sent later, the test fails before its next step or at its end.
   *
   * ```js
   * I.dontSeeRequest('/api/user');
   * I.dontSeeRequest('DELETE', '/api/users/*');
   * I.dontSeeRequest('POST', '/api/settings', 3); // within 3 seconds
   * ```
   *
   * @param {string|RegExp|object} [method] HTTP method, can be omitted
   * @param {string|RegExp|object|number} [url] URL glob, regular expression, or an object that describes the request
   * @param {number} [sec=1] time in seconds
   */
  async dontSeeRequest(method, url, sec) {
    this._checkInBackground(RequestPattern, arguments, { negated: true })
  }

  /**
   * Checks that the page has received a response to a request sent since the last action, or receives it within the given time.
   * Does not block the test: if there is no such response in time, the test fails before its next step or at its end.
   *
   * ```js
   * I.seeResponse('/api/user');
   * I.seeResponse('/api/user', 200);
   * I.seeResponse('POST', '/api/settings', 201);
   * I.seeResponse('POST', '/api/settings', 201, 10); // within 10 seconds
   * I.seeResponse({ url: '/api/user', status: [200, 304] });
   * ```
   *
   * To set the time but not the status, pass `null` as the status. The status can be left out when the time is less than 100 seconds:
   *
   * ```js
   * I.seeResponse('/api/report', null, 120);
   * I.seeResponse('/api/report', 20);
   * ```
   *
   * @param {string|RegExp|object} [method] HTTP method, can be omitted
   * @param {string|RegExp|object|number} [url] URL glob, regular expression, or an object that describes the request
   * @param {?number} [status] status code of the response, any by default
   * @param {number} [sec] time in seconds, `timeout` from config by default
   */
  async seeResponse(method, url, status, sec) {
    this._checkInBackground(ResponsePattern, arguments)
  }

  /**
   * Checks that the page has not received a response to a request sent since the last action, and does not receive it within the given time.
   * Fails at once if the response was already received. Otherwise, does not block the test:
   * if the response is received later, the test fails before its next step or at its end.
   *
   * ```js
   * I.dontSeeResponse('/api/user', 500);
   * I.dontSeeResponse('POST', '/api/settings', 403, 3); // within 3 seconds
   * I.dontSeeResponse({ url: '/api/**', status: [500, 502, 503] });
   * ```
   *
   * @param {string|RegExp|object} [method] HTTP method, can be omitted
   * @param {string|RegExp|object|number} [url] URL glob, regular expression, or an object that describes the request
   * @param {?number} [status] status code of the response, any by default
   * @param {number} [sec=1] time in seconds
   */
  async dontSeeResponse(method, url, status, sec) {
    this._checkInBackground(ResponsePattern, arguments, { negated: true })
  }

  /**
   * Waits until the page sends a request and returns it. A request sent since the last action is returned immediately.
   * `body` of the returned request is parsed if it is JSON.
   *
   * ```js
   * I.waitForRequest('/api/user');
   * I.waitForRequest('POST', '/api/settings', 10); // up to 10 seconds
   * const { method, url, headers, body } = await I.waitForRequest('POST', '/api/settings');
   * ```
   *
   * @param {string|RegExp|object} [method] HTTP method, can be omitted
   * @param {string|RegExp|object|number} [url] URL glob, regular expression, or an object that describes the request
   * @param {number} [sec] time in seconds, `timeout` from config by default
   * @returns {Promise<any>} request: `{ method, url, headers, body }`
   */
  async waitForRequest(method, url, sec) {
    if (this._isNativeCall('waitForRequest', arguments)) return this.nativeMethods.waitForRequest(...arguments)
    const { method: verb, url: address, headers, body } = await this._check(RequestPattern, arguments).result
    return { method: verb, url: address, headers, body }
  }

  /**
   * Waits until the page receives a response and returns it. A response to a request sent since the last action is returned immediately.
   * `data` of the returned response is parsed if it is JSON, otherwise it is text.
   *
   * ```js
   * I.waitForResponse('/api/user');
   * I.waitForResponse('POST', '/api/settings', 201);
   * I.waitForResponse('POST', '/api/settings', 201, 10); // up to 10 seconds
   * const { status, statusText, headers, data } = await I.waitForResponse('/api/user');
   * ```
   *
   * To set the time but not the status, pass `null` as the status. The status can be left out when the time is less than 100 seconds.
   *
   * A browser may drop the body of a response when the page is left. In this case reading `data` throws an error, other properties are available.
   *
   * @param {string|RegExp|object} [method] HTTP method, can be omitted
   * @param {string|RegExp|object|number} [url] URL glob, regular expression, or an object that describes the request
   * @param {?number} [status] status code of the response, any by default
   * @param {number} [sec] time in seconds, `timeout` from config by default
   * @returns {Promise<any>} response: `{ status, statusText, headers, data }`
   */
  async waitForResponse(method, url, status, sec) {
    if (this._isNativeCall('waitForResponse', arguments)) return this.nativeMethods.waitForResponse(...arguments)
    const check = this._check(ResponsePattern, arguments)
    const request = await check.result
    return this._passResponse(await this._readResponse(request, check.sec))
  }

  /**
   * Returns requests sent by the page since the test started.
   * `status` is not set for requests without a response.
   *
   * ```js
   * const requests = await I.grabRequests('/api/**');
   * const [{ method, url, headers, body, status }] = await I.grabRequests('POST', '/api/settings');
   * ```
   *
   * @param {string|RegExp|object} [method] HTTP method, can be omitted
   * @param {string|RegExp|object} [url] URL glob, regular expression, or an object that describes the request
   * @returns {Promise<any[]>} requests: `{ method, url, headers, body, status }`
   */
  async grabRequests(method, url) {
    this._assertAvailable()
    const [target] = RequestPattern.parse(arguments)
    const pattern = new RequestPattern(target)
    return this.observer.requests
      .filter(request => pattern.matches(request))
      .map(({ method, url, headers, body, response }) => ({ method, url, headers, body, status: response?.status }))
  }

  /**
   * Sends a request from the page and returns its response. The request is sent as the current user: it has cookies of the page,
   * but only when it is sent to the origin of the page. A relative URL requires an open page.
   * Fails when the request is not finished within `timeout` seconds from config.
   *
   * ```js
   * const { status, data } = await I.sendRequest('GET', '/api/user');
   * I.sendRequest('POST', '/api/settings', { theme: 'dark' });
   * I.sendRequest('DELETE', '/api/users/1', null, { 'X-Token': secret('123') });
   * ```
   *
   * @param {string} method HTTP method
   * @param {string} url URL of the request
   * @param {?object|string} [body] object is sent as JSON, string is sent as is
   * @param {object} [headers] headers of the request
   * @returns {Promise<any>} response: `{ status, statusText, headers, data }`
   */
  async sendRequest(method, url, body, headers) {
    this._assertAvailable()
    if (typeof method !== 'string' || typeof url !== 'string') throw new Error("sendRequest expects a method and a URL: I.sendRequest('GET', '/api/user')")
    if (!URL.canParse(url)) {
      const page = await this.browser.grabCurrentUrl()
      if (!/^https?:/.test(page)) throw new Error(`Can't send a request to the relative URL ${url} because no page is open (${page}). Open a page with I.amOnPage() first`)
    }
    const request = { method: method.toUpperCase(), url, headers: Headers.toObject(headers) }
    if (typeof body === 'string' || body instanceof Secret) {
      request.body = String(body)
    } else if (body !== undefined && body !== null) {
      request.body = JSON.stringify(body, revealSecret)
      request.headers = { 'content-type': 'application/json', ...request.headers }
    }
    const { timeout } = this.options
    // The page stops the request by itself soon after the time limit, otherwise WebDriver can't run the next script
    const sending = () => this.browser.executeScript(fetchFromPage, { ...request, timeout: timeout * 1000 + 100 })
    const { error, data, ...response } = await this._limitTime(timeout, `Request ${request.method} ${url} was not finished within ${timeout} sec`, sending)
    if (error) throw new Error(`Request ${request.method} ${url} was not sent: ${error}`)
    return this._passResponse({ ...response, data: parsePostData(data) })
  }

  /**
   * Answers matching requests of the page with the given response, they are not sent to the server.
   * A number after the URL is the status, 200 by default. Objects and arrays are sent as JSON, strings as plain text.
   *
   * ```js
   * I.mockRequest('GET', '/api/users', [{ name: 'jon' }]);
   * I.mockRequest('GET', '/api/users/1', 404, { error: 'Not found' });
   * I.mockRequest('/api/ping', 200);
   * ```
   *
   * Use an object to set headers of the response. Here `status`, `headers` and `body` describe the response, not the request:
   *
   * ```js
   * I.mockRequest({ method: 'GET', url: '/hello', headers: { 'Content-Type': 'text/html' }, body: '<h1>Hello</h1>' });
   * ```
   *
   * To set several cookies, pass an array: `headers: { 'Set-Cookie': ['a=1', 'b=2'] }`.
   *
   * If a request matches several mocks, the last added one is used. Mocks are removed after each test.
   *
   * @param {string|RegExp|object} [method] HTTP method, can be omitted
   * @param {string|RegExp|object|number} [url] URL glob, regular expression, or an object that describes the request and its response
   * @param {any} [status=200] status code of the response, from 200 to 599
   * @param {any} [body] body of the response
   */
  async mockRequest(method, url, status, body) {
    const [{ status: mockedStatus = 200, headers, body: mockedBody, ...target }, ...rest] = RequestPattern.parse(arguments)
    const response = { status: mockedStatus, headers, body: mockedBody }
    if (typeof rest[0] === 'number' || rest.length > 1) response.status = rest.shift() ?? mockedStatus
    if (rest.length) response.body = rest.shift()
    await this._addMock(new Mock(target, response))
  }

  /**
   * Blocks matching requests of the page: they fail as if the server is not available.
   * It works as a mock: the last added one is used, and it is removed after each test.
   *
   * ```js
   * I.blockRequest('https://www.google-analytics.com/**');
   * I.blockRequest('POST', '/api/settings');
   * ```
   *
   * @param {string|RegExp|object} [method] HTTP method, can be omitted
   * @param {string|RegExp|object} [url] URL glob, regular expression, or an object that describes the request
   */
  async blockRequest(method, url) {
    const [target] = RequestPattern.parse(arguments)
    await this._addMock(new Mock(target, null))
  }

  /**
   * Removes all mocks and blocks added by `mockRequest` and `blockRequest`.
   *
   * ```js
   * I.stopMocking();
   * ```
   */
  async stopMocking() {
    if (!this.observer.mocks.length) return
    this.observer.mocks = []
    await this.browser._interceptRequests(false)
  }

  _assertAvailable() {
    if (this.observer.unavailable) throw new Error(this.observer.unavailable)
  }

  _isNativeCall(name, args) {
    return typeof args[0] === 'function' && Boolean(this.nativeMethods[name])
  }

  _check(Pattern, args, { negated = false } = {}) {
    this._assertAvailable()
    const [target, time] = Pattern.parse(args)
    const sec = time ?? (negated ? 1 : this.options.timeout)
    if (!Number.isFinite(sec) || sec < 0) throw new Error(`Time in seconds is expected to be a number, got ${sec}`)
    return new Check(new Pattern(target), { negated, sec, observer: this.observer })
  }

  _checkInBackground(...options) {
    const check = this._check(...options)
    if (check.error) throw check.error
    check.inBackground = true
    this.backgroundChecks.push(check)
    this._queueChecks()
  }

  _hasUnfinishedChecks() {
    return this.backgroundChecks.some(check => !check.isFinished)
  }

  _throwFailedCheck() {
    const failed = this.backgroundChecks.find(check => check.error)
    if (failed) throw failed.error
  }

  // The recorder waits for its last task before it ends a test or a hook, so unfinished checks stay behind all queued steps
  _queueChecks() {
    if (this.queuedTask) return
    const task = recorder.add('check requests', () => this._finishChecks(task), false, false)
    const release = () => {
      if (this.queuedTask === task) this.queuedTask = null
    }
    this.queuedTask = task
    task.then(release, release)
  }

  async _finishChecks(task) {
    while (this.backgroundChecks.length) {
      if (recorder.promise() !== task) {
        this.queuedTask = null
        this._queueChecks()
        return
      }
      this._throwFailedCheck()
      if (!this._hasUnfinishedChecks()) return
      await new Promise(resolve => setTimeout(resolve, POLL_INTERVAL))
    }
  }

  _dropChecks() {
    this.backgroundChecks = []
    for (const check of this.observer.checks) check.cancel()
    for (const limit of this.timeLimits) limit.abort(new Error('the test has ended'))
  }

  // The signal passed to the task is aborted after the given time or when the test ends
  async _limitTime(sec, message, task) {
    const limit = new AbortController()
    const { promise: aborted, reject } = Promise.withResolvers()
    limit.signal.onabort = () => reject(limit.signal.reason)
    const timer = setTimeout(() => limit.abort(new Error(message)), sec * 1000)
    this.timeLimits.add(limit)
    try {
      return await Promise.race([task(limit.signal), aborted])
    } finally {
      clearTimeout(timer)
      this.timeLimits.delete(limit)
    }
  }

  async _readResponse({ method, url, response: { status, statusText, headers, data } }, sec) {
    const response = { status, statusText, headers }
    try {
      response.data = parsePostData(String(await this._limitTime(sec, `not received within ${sec} sec`, data)))
    } catch (err) {
      const message = `Body of the response ${status} to ${method} ${url} is not available: ${err.message}`
      Object.defineProperty(response, 'data', {
        get() {
          throw new Error(message)
        },
      })
    }
    return response
  }

  async _passResponse(response) {
    if (this.options.onResponse) await this.options.onResponse(response)
    return response
  }

  async _addMock(mock) {
    this._assertAvailable()
    if (!this.observer.mocks.length) await this.browser._interceptRequests(true)
    this.observer.mocks.push(mock)
  }
}

async function fetchFromPage({ method, url, headers, body, timeout }) {
  const limit = new AbortController()
  const timer = setTimeout(() => limit.abort(), timeout)
  try {
    const response = await fetch(url, { method, headers, body, signal: limit.signal })
    return { status: response.status, statusText: response.statusText, headers: Object.fromEntries(response.headers.entries()), data: await response.text() }
  } catch (err) {
    return { error: String(err) }
  } finally {
    clearTimeout(timer)
  }
}

export default BrowserRequest
