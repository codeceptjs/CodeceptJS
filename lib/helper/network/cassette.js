import fs from 'fs'
import path from 'path'

const TEXT_MIME = /^text\/|json|javascript|ecmascript|xml|x-www-form-urlencoded|svg/i

function globToRegExp(glob) {
  let re = ''
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]
    if (ch === '*') {
      if (glob[i + 1] === '*') {
        re += '.*'
        i++
      } else {
        re += '[^/]*'
      }
    } else if ('\\^$+?.()|{}[]/'.includes(ch)) {
      re += `\\${ch}`
    } else {
      re += ch
    }
  }
  return new RegExp(`^${re}$`)
}

function toPatterns(match) {
  if (match === undefined || match === null) return []
  return (Array.isArray(match) ? match : [match]).map(p => (p instanceof RegExp ? p : globToRegExp(String(p))))
}

function headersToArray(headers) {
  if (!headers) return []
  if (Array.isArray(headers)) return headers.map(h => ({ name: String(h.name), value: String(h.value) }))
  const list = []
  for (const [name, value] of Object.entries(headers)) {
    if (value === undefined || value === null) continue
    if (Array.isArray(value)) value.forEach(v => list.push({ name, value: String(v) }))
    else list.push({ name, value: String(value) })
  }
  return list
}

function headerValue(headers, name) {
  const found = headersToArray(headers).find(h => h.name.toLowerCase() === name)
  return found ? found.value : ''
}

function isText(mimeType, body) {
  if (mimeType) return TEXT_MIME.test(mimeType)
  return Buffer.from(body.toString('utf8'), 'utf8').equals(body)
}

function toBuffer(body) {
  if (body === undefined || body === null) return Buffer.alloc(0)
  if (Buffer.isBuffer(body)) return body
  if (body instanceof ArrayBuffer) return Buffer.from(body)
  if (ArrayBuffer.isView(body)) return Buffer.from(body.buffer, body.byteOffset, body.byteLength)
  if (typeof body === 'string') return Buffer.from(body, 'utf8')
  return Buffer.from(JSON.stringify(body), 'utf8')
}

function bodyText(postData) {
  if (postData === undefined || postData === null) return undefined
  if (typeof postData === 'string') return postData
  return toBuffer(postData).toString('utf8')
}

function requestKey(method, url) {
  const parsed = new URL(url)
  const query = [...parsed.searchParams.entries()].sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0) : a[0] < b[0] ? -1 : 1))
  const qs = new URLSearchParams(query).toString()
  return `${String(method || 'GET').toUpperCase()} ${parsed.pathname}${qs ? `?${qs}` : ''}`
}

const STRIPPED_HEADERS = ['content-length', 'content-encoding', 'transfer-encoding']

class Cassette {
  constructor(file, { match } = {}) {
    this.file = file
    this.entries = []
    this.patterns = toPatterns(match)
    this.served = new Map()
    this.misses = []
    this.hint = ''
  }

  static load(file, options = {}) {
    const cassette = new Cassette(file, options)
    const har = JSON.parse(fs.readFileSync(file, 'utf8'))
    const dir = path.dirname(file)
    cassette.entries = (har?.log?.entries || []).map(entry => {
      const content = entry.response?.content
      if (content && content._file && content.text === undefined) {
        const raw = fs.readFileSync(path.join(dir, content._file))
        if (isText(content.mimeType, raw)) content.text = raw.toString('utf8')
        else {
          content.text = raw.toString('base64')
          content.encoding = 'base64'
        }
      }
      return entry
    })
    return cassette
  }

  get exists() {
    return fs.existsSync(this.file)
  }

  matches(url) {
    const href = typeof url === 'string' ? url : url?.href || String(url)
    return this.patterns.some(p => {
      p.lastIndex = 0
      return p.test(href)
    })
  }

  find({ method = 'GET', url, postData } = {}) {
    const key = requestKey(method, url)
    const body = bodyText(postData)
    const candidates = this.entries.filter(entry => {
      if (requestKey(entry.request.method, entry.request.url) !== key) return false
      const recorded = entry.request.postData?.text
      if (recorded === undefined || recorded === null || recorded === '') return true
      return recorded === (body ?? '')
    })
    if (!candidates.length) return null
    const counterKey = `${key}\n${body ?? ''}`
    const index = this.served.get(counterKey) || 0
    this.served.set(counterKey, index + 1)
    return candidates[Math.min(index, candidates.length - 1)]
  }

  record({ method = 'GET', url, headers, postData } = {}, { status, statusText = '', headers: responseHeaders, body } = {}) {
    const requestHeaders = headersToArray(headers)
    const resHeaders = headersToArray(responseHeaders)
    const buffer = toBuffer(body)
    const mimeType = headerValue(resHeaders, 'content-type')
    const content = { size: buffer.length, mimeType }
    if (isText(mimeType, buffer)) content.text = buffer.toString('utf8')
    else {
      content.text = buffer.toString('base64')
      content.encoding = 'base64'
    }
    const parsed = new URL(url)
    const request = {
      method: String(method).toUpperCase(),
      url,
      httpVersion: 'HTTP/1.1',
      cookies: [],
      headers: requestHeaders,
      queryString: [...parsed.searchParams.entries()].map(([name, value]) => ({ name, value })),
      headersSize: -1,
      bodySize: -1,
    }
    const text = bodyText(postData)
    if (text !== undefined && text !== '') {
      request.postData = { mimeType: headerValue(requestHeaders, 'content-type'), text }
    }
    const entry = {
      startedDateTime: new Date().toISOString(),
      time: 0,
      request,
      response: {
        status,
        statusText,
        httpVersion: 'HTTP/1.1',
        cookies: [],
        headers: resHeaders,
        content,
        redirectURL: headerValue(resHeaders, 'location'),
        headersSize: -1,
        bodySize: -1,
      },
      cache: {},
      timings: { send: 0, wait: 0, receive: 0 },
    }
    this.entries.push(entry)
    return entry
  }

  responseFor(entry) {
    const { response } = entry
    const content = response.content || {}
    const text = content.text || ''
    const body = content.encoding === 'base64' ? Buffer.from(text, 'base64') : Buffer.from(text, 'utf8')
    const headers = headersToArray(response.headers).filter(h => !STRIPPED_HEADERS.includes(h.name.toLowerCase()))
    return { status: response.status, statusText: response.statusText || '', headers, body }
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
        entries: this.entries,
      },
    }
  }

  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true })
    fs.writeFileSync(this.file, `${JSON.stringify(this.toJSON(), null, 2)}\n`)
  }
}

function headersToObject(headers) {
  const result = {}
  for (const { name, value } of headersToArray(headers)) {
    const key = name.toLowerCase()
    if (result[key] === undefined) result[key] = value
    else result[key] = key === 'set-cookie' ? `${result[key]}\n${value}` : `${result[key]}, ${value}`
  }
  return result
}

export default Cassette
export { Cassette, globToRegExp, requestKey, headersToArray, headersToObject }
