import promiseRetry from 'promise-retry'
import { Headers } from '../network/cassette.js'

const MAX_BODY_SIZE = 10 * 1024 * 1024

export default class BidiNetwork {
  constructor(browser, { pageRequests, blockResources, debug }) {
    const destinations = { image: ['image'], media: ['audio', 'video', 'track'], font: ['font'], stylesheet: ['style'] }
    this.browser = browser
    this.pageRequests = pageRequests
    this.debug = debug
    this.blocked = blockResources.flatMap(type => destinations[type])
    this.intercepts = new Set()
    this.activeIntercept = null
    this.collectsRequestBodies = false
    this.requestBodies = new Map()
    this.failedIds = new Set()
  }

  static hopId({ request, redirectCount }) {
    return `${request.request}:${redirectCount}`
  }

  static decode({ type, value }) {
    return type === 'base64' ? Buffer.from(value, 'base64') : value
  }

  static readHeaders(headers) {
    const list = headers.map(({ name, value }) => ({ name: name.toLowerCase(), value: String(BidiNetwork.decode(value)) }))
    return [...new Map(list.map(header => [`${header.name}:${header.value}`, header])).values()]
  }

  async start(intercept) {
    const handlers = { 'network.beforeRequestSent': this.onRequest }
    if (this.pageRequests) {
      Object.assign(handlers, { 'network.responseCompleted': this.onResponse, 'network.fetchError': this.onFailure })
      await this.collectBodies()
    }
    for (const [event, handler] of Object.entries(handlers)) {
      this.browser.on(event, params => handler.call(this, params).catch(err => this.debug(err.message)))
    }
    await this.browser.sessionSubscribe({ events: Object.keys(handlers) })
    await this.interceptRequests(intercept)
  }

  async collectBodies() {
    const collect = async dataTypes => this.browser.networkAddDataCollector({ dataTypes, maxEncodedDataSize: MAX_BODY_SIZE })
    try {
      await collect(['request', 'response'])
      this.collectsRequestBodies = true
    } catch (err) {
      await collect(['response']).catch(err => this.debug(err.message))
    }
  }

  async interceptRequests(on) {
    const isNeeded = on || this.blocked.length > 0
    if (isNeeded === Boolean(this.activeIntercept)) return
    if (!isNeeded) {
      const intercept = this.activeIntercept
      this.activeIntercept = null
      await this.browser.networkRemoveIntercept({ intercept }).catch(err => this.debug(err.message))
      return
    }
    this.adding = this.browser.networkAddIntercept({ phases: ['beforeRequestSent'] }).then(({ intercept }) => {
      this.intercepts.add(intercept)
      this.activeIntercept = intercept
    })
    await this.adding
  }

  async onRequest(event) {
    const { request, context, isBlocked, intercepts } = event
    const id = BidiNetwork.hopId(event)
    // network.getData has no request bodies in Chrome 140 and loses the body of a request answered with a redirect in Chrome 159
    const details = { method: request.method, url: request.url, headers: BidiNetwork.readHeaders(request.headers), body: request['goog:postData'] }
    if (details.body === undefined && request.bodySize > 0 && this.collectsRequestBodies) {
      this.requestBodies.set(
        id,
        this.getData(request, 'request').then(String, err => this.debug(err.message)),
      )
      details.body = await this.requestBodies.get(id)
      this.requestBodies.delete(id)
    }
    this.pageRequests?.sent(id, details)
    if (!isBlocked) return
    await this.adding
    if (!intercepts.some(intercept => this.intercepts.has(intercept))) return
    try {
      await this.answer(request, details, context)
    } catch (err) {
      this.debug(err.message)
      await this.browser.networkFailRequest({ request: request.request })
    }
  }

  async answer({ request, destination }, details, context) {
    let answer = this.pageRequests?.mockFor(details)
    if (answer && !answer.abort) {
      // Chrome 140 leaves out the Origin header, the answer to a cross-origin request depends on it
      if (!details.headers.some(({ name }) => name === 'origin')) {
        const { contexts } = await this.browser.browsingContextGetTree({ maxDepth: 0, ...(context && { root: context }) })
        answer = this.pageRequests.mockFor({ ...details, headers: [...details.headers, { name: 'origin', value: new URL(contexts[0].url).origin }] }) ?? answer
      }
      const headers = Headers.toArray(answer.headers).map(({ name, value }) => ({ name, value: { type: 'string', value } }))
      const body = { type: 'base64', value: Buffer.from(answer.body).toString('base64') }
      return this.browser.networkProvideResponse({ request, statusCode: answer.status, headers, body })
    }
    if (answer || this.blocked.includes(destination)) return this.browser.networkFailRequest({ request })
    return this.browser.networkContinueRequest({ request })
  }

  async onResponse(event) {
    const { request, response } = event
    const id = BidiNetwork.hopId(event)
    await this.requestBodies.get(id)
    const { status, statusText } = response
    const isRedirect = [301, 302, 303, 307, 308].includes(status)
    const data = async signal => (isRedirect ? '' : this.readResponse(id, request, signal))
    this.pageRequests.answered(id, { status, statusText, headers: BidiNetwork.readHeaders(response.headers), data })
  }

  async onFailure(event) {
    const id = BidiNetwork.hopId(event)
    await this.requestBodies.get(id)
    this.failedIds.add(id)
    this.pageRequests.failed(id, event.errorText)
  }

  // Chrome 140 reports a response before its body is received, and reports an empty body as a failure after the response
  readResponse(id, request, signal) {
    return promiseRetry({ forever: true, minTimeout: 100, factor: 1 }, retry => {
      signal.throwIfAborted()
      return this.getData(request, 'response').catch(err => {
        if (!err.message.includes('No data found')) throw err
        return this.failedIds.has(id) ? '' : retry(err)
      })
    })
  }

  async getData({ request }, dataType) {
    const { bytes } = await this.browser.networkGetData({ dataType, request })
    return BidiNetwork.decode(bytes)
  }
}
