import { validateHeaderName, validateHeaderValue } from 'node:http'
import { minimatch } from 'minimatch'

import AssertionFailedError from '../../assert/error.js'
import Secret from '../../secret.js'
import store from '../../store.js'
import { decodeUrl } from '../../utils.js'
import { Headers } from '../network/cassette.js'
import { allRequestPostDataValuePairsMatchExtreme, parsePostData } from '../network/utils.js'

const METHODS = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS', 'TRACE', 'CONNECT', '*']
const MAX_LISTED_REQUESTS = 20

export const revealSecret = (key, value) => (value instanceof Secret ? value.toString() : value)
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

export class RequestPattern {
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

export class ResponsePattern extends RequestPattern {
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

export class Check {
  constructor(pattern, { negated, sec, pageRequests }) {
    this.pattern = pattern
    this.negated = negated
    this.sec = sec
    this.pageRequests = pageRequests
    this.from = pageRequests.actionStart
    this.step = store.currentStep
    this.inBackground = false
    this.isFinished = false
    this.error = null

    const { promise, resolve, reject } = Promise.withResolvers()
    this.result = promise
    this.resolve = resolve
    this.reject = reject
    promise.catch(() => {})

    pageRequests.checks.add(this)
    this.timer = setTimeout(() => this.finish(), sec * 1000)
    const found = this.window.find(request => pattern.matches(request))
    if (found) this.finish(found)
  }

  get window() {
    return this.pageRequests.all.slice(this.from)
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
    this.pageRequests.checks.delete(this)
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

export class Mock {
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
    if (given['set-cookie']) given['set-cookie'] = given['set-cookie'].split('\n')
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

/**
 * Requests that the page has sent during the test, and mocks for the next ones.
 *
 * A browser helper fills it from network events of its browser: it calls `sent`, `answered` and `failed`,
 * and `mockFor` to find out how to answer a request. BrowserRequest reads it to check requests.
 */
export default class PageRequests {
  constructor() {
    this.unavailable = null
    this.checks = new Set()
    this.mocks = []
    this.reset()
  }

  reset() {
    this.all = []
    this.byId = new Map()
    this.actionStart = 0
  }

  startAction() {
    this.actionStart = this.all.length
  }

  sent(id, details) {
    const request = new PageRequest(details)
    if (request.isPreflight || /^(data|blob):/.test(request.url)) return
    request.index = this.all.push(request) - 1
    this.byId.set(id, request)
    this.notify(request)
  }

  answered(id, { status, statusText = '', headers, data }) {
    const request = this.byId.get(id)
    if (!request) return
    request.response = { status, statusText, headers: Headers.toObject(headers), data }
    this.notify(request)
  }

  failed(id, errorText) {
    const request = this.byId.get(id)
    if (request) request.error = errorText
  }

  notify(request) {
    for (const check of [...this.checks]) {
      if (request.index >= check.from && check.pattern.matches(request)) check.finish(request)
    }
  }

  mockFor(details) {
    const request = new PageRequest(details)
    const { isPreflight } = request
    if (isPreflight) request.method = request.headers['access-control-request-method'].toUpperCase()
    const mock = this.mocks.findLast(({ pattern }) => pattern.matches(request))
    return mock ? mock.answer(request, isPreflight) : null
  }
}
