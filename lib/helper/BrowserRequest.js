import Helper from '@codeceptjs/helper'

import Secret from '../secret.js'
import recorder from '../recorder.js'
import PageRequests, { Check, Mock, RequestPattern, ResponsePattern, revealSecret } from './extras/PageRequests.js'
import { Headers } from './network/cassette.js'
import { parsePostData } from './network/utils.js'

const POLL_INTERVAL = 10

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
    this.pageRequests = new PageRequests()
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
    const browser = helper ? this.helpers[helper] : Object.values(this.helpers).find(({ _trackRequests }) => _trackRequests)
    if (!browser?._trackRequests) {
      const reason = helper ? `helper ${helper} is not enabled or can't observe requests` : 'no enabled helper can observe requests'
      throw new Error(`BrowserRequest requires a browser helper like Playwright, Puppeteer or WebDriver, but ${reason}. Enabled helpers: ${Object.keys(this.helpers).join(', ')}`)
    }
    this.browser = browser
    for (const name of ['waitForRequest', 'waitForResponse']) {
      if (!browser[name]) continue
      this.nativeMethods[name] = browser[name].bind(browser)
      browser[name] = (...args) => this[name](...args)
    }
    await browser._trackRequests(this.pageRequests)
  }

  _before() {
    this._dropChecks()
    this.pageRequests.reset()
  }

  _beforeStep(step) {
    this._throwFailedCheck()
    if (this._hasUnfinishedChecks()) this._queueChecks()
    if (step.helper === this.browser && !/^(see|dontSee|grab|wait)/.test(step.helperMethod)) this.pageRequests.startAction()
  }

  _passed() {
    this._dropChecks()
  }

  _failed() {
    this._dropChecks()
  }

  async _after() {
    this._dropChecks()
    this.pageRequests.reset()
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
    return this.pageRequests.all.filter(request => pattern.matches(request)).map(({ method, url, headers, body, response }) => ({ method, url, headers, body, status: response?.status }))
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
    if (!this.pageRequests.mocks.length) return
    this.pageRequests.mocks = []
    await this.browser._interceptRequests(false)
  }

  _assertAvailable() {
    if (this.pageRequests.unavailable) throw new Error(this.pageRequests.unavailable)
  }

  _isNativeCall(name, args) {
    return typeof args[0] === 'function' && Boolean(this.nativeMethods[name])
  }

  _check(Pattern, args, { negated = false } = {}) {
    this._assertAvailable()
    const [target, time] = Pattern.parse(args)
    const sec = time ?? (negated ? 1 : this.options.timeout)
    if (!Number.isFinite(sec) || sec < 0) throw new Error(`Time in seconds is expected to be a number, got ${sec}`)
    return new Check(new Pattern(target), { negated, sec, pageRequests: this.pageRequests })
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
    for (const check of this.pageRequests.checks) check.cancel()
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
    if (!this.pageRequests.mocks.length) await this.browser._interceptRequests(true)
    this.pageRequests.mocks.push(mock)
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
