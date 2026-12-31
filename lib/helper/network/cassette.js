import fs from 'fs'
import path from 'path'
import axios, { AxiosError, AxiosHeaders } from 'axios'
import { minimatch } from 'minimatch'

class Headers {
  static toArray(headers) {
    if (!headers) return []
    if (typeof headers.toJSON === 'function') headers = headers.toJSON()
    if (Array.isArray(headers)) return headers.map(h => ({ name: String(h.name), value: String(h.value) }))
    const list = []
    for (const [name, value] of Object.entries(headers)) {
      if (value === undefined || value === null) continue
      if (Array.isArray(value)) value.forEach(v => list.push({ name, value: String(v) }))
      else list.push({ name, value: String(value) })
    }
    return list
  }

  static toObject(headers) {
    const result = {}
    for (const { name, value } of Headers.toArray(headers)) {
      const key = name.toLowerCase()
      if (result[key] === undefined) result[key] = value
      else result[key] = key === 'set-cookie' ? `${result[key]}\n${value}` : `${result[key]}, ${value}`
    }
    return result
  }

  static getAll(headers, name) {
    return Headers.toArray(headers)
      .filter(h => h.name.toLowerCase() === name)
      .map(h => h.value)
  }

  static get(headers, name) {
    return Headers.getAll(headers, name)[0] || ''
  }
}

class Body {
  static toBuffer(body) {
    if (body === undefined || body === null) return Buffer.alloc(0)
    if (Buffer.isBuffer(body)) return body
    if (body instanceof ArrayBuffer) return Buffer.from(body)
    if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength)
    if (typeof body === 'string') return Buffer.from(body, 'utf8')
    return Buffer.from(JSON.stringify(body), 'utf8')
  }

  static toText(body) {
    if (body === undefined || body === null) return undefined
    if (typeof body === 'string') return body
    return Body.toBuffer(body).toString('utf8')
  }

  static isText(mimeType, buffer) {
    if (mimeType) return /^text\/|json|javascript|ecmascript|xml|x-www-form-urlencoded|svg/i.test(mimeType)
    return Buffer.from(buffer.toString('utf8'), 'utf8').equals(buffer)
  }

  static toContent(mimeType, body) {
    const buffer = Body.toBuffer(body)
    const content = { size: buffer.length, mimeType }
    if (Body.isText(mimeType, buffer)) return { ...content, text: buffer.toString('utf8') }
    return { ...content, text: buffer.toString('base64'), encoding: 'base64' }
  }

  static fromContent(content = {}) {
    return Buffer.from(content.text || '', content.encoding === 'base64' ? 'base64' : 'utf8')
  }
}

class LiveTrigger {
  constructor(spec) {
    const parts = String(spec).trim().split(/\s+/)
    this.pattern = parts.pop()
    this.method = (parts.pop() || '').toUpperCase()
    this.mutation = !this.method && this.pattern === 'mutation'
  }

  watches(href) {
    if (this.mutation) return false
    return minimatch(this.pattern.startsWith('/') ? new URL(href).pathname : href, this.pattern, { dot: true })
  }

  hits({ method = 'GET', url } = {}) {
    const verb = String(method).toUpperCase()
    if (this.mutation) return !['GET', 'HEAD', 'OPTIONS'].includes(verb)
    return (!this.method || this.method === verb) && this.watches(Cassette.href(url))
  }
}

class Cassette {
  constructor(file, { match, liveAfter } = {}) {
    this.trigger = liveAfter ? new LiveTrigger(liveAfter) : null
    this.live = false
    this.onLive = null
    this.onAnswer = null
    this.file = file
    this.entries = []
    this.socketEntries = []
    this.sockets = null
    this.patterns = match === undefined || match === null ? [] : [].concat(match)
    this.served = new Map()
    this.misses = []
    this.hint = ''
  }

  static load(file, options = {}) {
    const cassette = new Cassette(file, options)
    const har = JSON.parse(fs.readFileSync(file, 'utf8'))
    const recorded = har?.log?.entries || []
    const isSocket = entry => entry._resourceType === 'websocket'
    cassette.socketEntries = recorded.filter(isSocket)
    cassette.entries = recorded.filter(entry => !isSocket(entry)).map(entry => {
      const content = entry.response?.content
      if (content && content._file && content.text === undefined) {
        const raw = fs.readFileSync(path.join(path.dirname(file), content._file))
        Object.assign(content, Body.toContent(content.mimeType, raw))
      }
      return entry
    })
    return cassette
  }

  static key(method, url) {
    const parsed = new URL(url)
    parsed.searchParams.sort()
    const query = parsed.searchParams.toString()
    return `${String(method || 'GET').toUpperCase()} ${parsed.pathname}${query ? `?${query}` : ''}`
  }

  get exists() {
    return fs.existsSync(this.file)
  }

  static href(url) {
    return typeof url === 'string' ? url : url?.href || String(url)
  }

  matches(url) {
    if (this.live) return false
    const href = Cassette.href(url)
    return this.covers(href) || !!this.trigger?.watches(href)
  }

  passes(request) {
    if (!this.matches(request.url)) return true
    if (this.trigger?.hits(request)) {
      this.live = true
      if (this.onLive) this.onLive(request)
      return true
    }
    return !this.covers(Cassette.href(request.url))
  }

  covers(href) {
    return this.patterns.some(pattern => {
      if (!(pattern instanceof RegExp)) return minimatch(href, String(pattern), { dot: true })
      pattern.lastIndex = 0
      return pattern.test(href)
    })
  }

  find({ method = 'GET', url, postData } = {}) {
    const key = Cassette.key(method, url)
    const body = Body.toText(postData) ?? ''
    const candidates = this.entries.filter(entry => {
      if (Cassette.key(entry.request.method, entry.request.url) !== key) return false
      const recorded = entry.request.postData?.text
      return !recorded || recorded === body
    })
    const entry = this.next(`${key}\n${body}`, candidates)
    if (entry) this.onAnswer?.(entry)
    return entry
  }

  findSocket(url) {
    const key = Cassette.key('GET', url)
    return this.next(`WebSocket ${key}`, this.socketEntries.filter(({ request }) => Cassette.key('GET', request.url) === key))
  }

  next(counter, candidates) {
    if (!candidates.length) return null
    const index = this.served.get(counter) || 0
    this.served.set(counter, index + 1)
    return candidates[Math.min(index, candidates.length - 1)]
  }

  recordSocket(url) {
    const entry = Cassette.entry({ url }, { status: 101, statusText: 'Switching Protocols' })
    Object.assign(entry, { _resourceType: 'websocket', _webSocketMessages: [] })
    this.socketEntries.push(entry)
    return entry
  }

  record(request, response) {
    const entry = Cassette.entry(request, response)
    this.entries.push(entry)
    return entry
  }

  static entry({ method = 'GET', url, headers, postData, startedAt = Date.now() } = {}, { status, statusText = '', headers: responseHeaders, body } = {}) {
    const requestHeaders = Headers.toArray(headers)
    const resHeaders = Headers.toArray(responseHeaders)
    const request = {
      method: String(method).toUpperCase(),
      url,
      httpVersion: 'HTTP/1.1',
      cookies: [],
      headers: requestHeaders,
      queryString: [...new URL(url).searchParams.entries()].map(([name, value]) => ({ name, value })),
      headersSize: -1,
      bodySize: -1,
    }
    const text = Body.toText(postData)
    if (text) request.postData = { mimeType: Headers.get(requestHeaders, 'content-type'), text }
    return {
      startedDateTime: new Date(startedAt).toISOString(),
      time: 0,
      request,
      response: {
        status,
        statusText,
        httpVersion: 'HTTP/1.1',
        cookies: [],
        headers: resHeaders,
        content: Body.toContent(Headers.get(resHeaders, 'content-type'), body),
        redirectURL: Headers.get(resHeaders, 'location'),
        headersSize: -1,
        bodySize: -1,
      },
      cache: {},
      timings: { send: 0, wait: 0, receive: 0 },
    }
  }

  responseFor(entry) {
    const { response } = entry
    const decoded = ['content-length', 'content-encoding', 'transfer-encoding']
    const headers = Headers.toArray(response.headers).filter(h => !decoded.includes(h.name.toLowerCase()))
    return { status: response.status, statusText: response.statusText || '', headers, body: Body.fromContent(response.content) }
  }

  miss({ method = 'GET', url } = {}) {
    const line = `No cassette entry for ${String(method).toUpperCase()} ${url} in ${this.file}${this.hint ? `. ${this.hint}` : ''}`
    this.misses.push(line)
    return line
  }

  toJSON() {
    return {
      log: {
        version: '1.2',
        creator: { name: 'CodeceptJS', version: '1.0' },
        pages: [],
        entries: [...this.entries, ...this.socketEntries],
      },
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    fs.writeFileSync(this.file, `${JSON.stringify(this.toJSON(), null, 2)}\n`)
  }
}

class AxiosCassette {
  constructor(instance) {
    this.cassette = null
    this.mode = null
    this.send = axios.getAdapter(instance.defaults.adapter)
    instance.defaults.adapter = config => this.handle(config)
  }

  use(cassette, mode = 'replay') {
    this.cassette = cassette || null
    this.mode = cassette ? mode : null
  }

  async handle(config) {
    if (!this.cassette || config.responseType === 'stream') return this.send(config)
    const request = {
      method: (config.method || 'get').toUpperCase(),
      url: axios.getUri(config),
      headers: Headers.toArray(config.headers),
      postData: typeof config.data === 'string' || Buffer.isBuffer(config.data) ? config.data : undefined,
      startedAt: Date.now(),
    }
    if (this.cassette.passes(request)) return this.send(config)
    return this.mode === 'replay' ? this.replay(request, config) : this.record(request, config)
  }

  async replay(request, config) {
    const entry = this.cassette.find(request)
    if (!entry) throw new AxiosError(this.cassette.miss(request), AxiosError.ERR_NETWORK, config, null)
    const recorded = this.cassette.responseFor(entry)
    const response = {
      data: config.responseType === 'arraybuffer' ? recorded.body : recorded.body.toString('utf8'),
      status: recorded.status,
      statusText: recorded.statusText,
      headers: AxiosHeaders.from(Headers.toObject(recorded.headers)),
      config,
      request: {},
    }
    if (!config.validateStatus || config.validateStatus(response.status)) return response
    const code = response.status < 500 ? AxiosError.ERR_BAD_REQUEST : AxiosError.ERR_BAD_RESPONSE
    throw new AxiosError(`Request failed with status code ${response.status}`, code, config, response.request, response)
  }

  async record(request, config) {
    const store = res => this.cassette.record(request, { status: res.status, statusText: res.statusText, headers: res.headers, body: res.data })
    try {
      const response = await this.send(config)
      store(response)
      return response
    } catch (err) {
      if (err?.response) store(err.response)
      throw err
    }
  }
}

export default Cassette
export { Cassette, AxiosCassette, Headers }
