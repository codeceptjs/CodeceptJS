import { expect } from 'chai'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'

import Cassette, { Headers } from '../../../lib/helper/network/cassette.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const fixture = path.join(__dirname, '../../data/vcr/playwright-recorded.har')

const json = (body, extra = {}) => ({ status: 200, statusText: 'OK', headers: { 'content-type': 'application/json', ...extra }, body: JSON.stringify(body) })

describe('Cassette', () => {
  let tmpDir

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codeceptjs-cassette-'))
  })

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true })
  })

  describe('#matches', () => {
    it('matches ** across path segments and * within one', () => {
      const cassette = new Cassette('x.har', { match: '**/api/*' })
      expect(cassette.matches('http://localhost:3000/api/users')).to.be.true
      expect(cassette.matches('http://localhost:3000/v1/api/users?page=2')).to.be.true
      expect(cassette.matches('http://localhost:3000/api/users/1')).to.be.false
      expect(cassette.matches('http://localhost:3000/apix/users')).to.be.false
    })

    it('treats regexp characters in globs literally', () => {
      const cassette = new Cassette('x.har', { match: '**/a.json' })
      expect(cassette.matches('http://h/aXjson')).to.be.false
      expect(cassette.matches('http://h/a.json')).to.be.true
    })

    it('matches a full URL pattern with a query string and hidden segments', () => {
      const cassette = new Cassette('x.har', { match: ['https://app.io/api/**', 'https://app.io/'] })
      expect(cassette.matches('https://app.io/api/users?page=2&sort=name')).to.be.true
      expect(cassette.matches('https://app.io/api/.well-known/x')).to.be.true
      expect(cassette.matches('https://app.io/')).to.be.true
      expect(cassette.matches('https://other.io/ghost/api/posts')).to.be.false
    })

    it('accepts RegExp and arrays of patterns', () => {
      const cassette = new Cassette('x.har', { match: [/graphql$/, '**/rest/**'] })
      expect(cassette.matches('http://h/graphql')).to.be.true
      expect(cassette.matches('http://h/rest/a/b')).to.be.true
      expect(cassette.matches('http://h/other')).to.be.false
    })

    it('matches nothing without patterns', () => {
      expect(new Cassette('x.har').matches('http://h/api/x')).to.be.false
    })

    it('accepts URL objects', () => {
      expect(new Cassette('x.har', { match: '**/api/**' }).matches(new URL('http://h/api/x'))).to.be.true
    })
  })

  describe('liveAfter', () => {
    const get = { method: 'GET', url: 'http://h/api/products' }
    const post = { method: 'POST', url: 'http://h/api/products' }

    it('passes only unmatched requests without liveAfter', () => {
      const cassette = new Cassette('x.har', { match: '**/api/**' })
      expect(cassette.passes(get)).to.be.false
      expect(cassette.passes(post)).to.be.false
      expect(cassette.passes({ method: 'GET', url: 'http://h/assets/app.js' })).to.be.true
      expect(cassette.live).to.be.false
    })

    it('goes live at the named request and stays live', () => {
      const cassette = new Cassette('x.har', { match: '**/api/**', liveAfter: 'POST /api/products' })
      const seen = []
      cassette.onLive = request => seen.push(request)
      expect(cassette.passes(get)).to.be.false
      expect(cassette.passes({ method: 'POST', url: 'http://h/api/login' })).to.be.false
      expect(cassette.passes(post)).to.be.true
      expect(cassette.live).to.be.true
      expect(cassette.passes(get)).to.be.true
      expect(cassette.matches(get.url)).to.be.false
      expect(seen).to.deep.equal([post])
    })

    it('accepts a path glob, a full URL glob and a pattern without a method', () => {
      expect(new Cassette('x.har', { match: '**/api/**', liveAfter: 'PUT /api/products/*' }).passes({ method: 'PUT', url: 'http://h/api/products/7?x=1' })).to.be.true
      expect(new Cassette('x.har', { match: '**/api/**', liveAfter: 'post http://h/api/**' }).passes(post)).to.be.true
      expect(new Cassette('x.har', { match: '**/api/**', liveAfter: '/api/products' }).passes(get)).to.be.true
    })

    it('goes live at a request outside match', () => {
      const cassette = new Cassette('x.har', { match: '**/api/products', liveAfter: 'POST /api/discounts' })
      expect(cassette.matches('http://h/api/discounts')).to.be.true
      expect(cassette.passes({ method: 'GET', url: 'http://h/api/discounts' })).to.be.true
      expect(cassette.live).to.be.false
      expect(cassette.passes({ method: 'POST', url: 'http://h/api/discounts' })).to.be.true
      expect(cassette.passes(get)).to.be.true
    })

    it('goes live at the first matching mutation', () => {
      const cassette = new Cassette('x.har', { match: '**/api/**', liveAfter: 'mutation' })
      expect(cassette.passes(get)).to.be.false
      expect(cassette.passes({ method: 'DELETE', url: 'http://h/other/1' })).to.be.true
      expect(cassette.live).to.be.false
      expect(cassette.passes({ method: 'DELETE', url: 'http://h/api/products/1' })).to.be.true
      expect(cassette.live).to.be.true
    })
  })

  describe('#find', () => {
    it('ignores the origin', () => {
      const cassette = new Cassette('x.har', { match: '**' })
      cassette.record({ method: 'GET', url: 'http://localhost:3000/api/users' }, json([1]))
      expect(cassette.find({ method: 'GET', url: 'https://staging.example.com:8443/api/users' })).to.exist
      expect(cassette.find({ method: 'POST', url: 'http://localhost:3000/api/users' })).to.be.null
      expect(cassette.find({ method: 'GET', url: 'http://localhost:3000/api/users/1' })).to.be.null
    })

    it('ignores the order of query parameters but not their values', () => {
      const cassette = new Cassette('x.har', { match: '**' })
      cassette.record({ method: 'GET', url: 'http://h/api/users?page=2&sort=name' }, json([1]))
      expect(cassette.find({ method: 'get', url: 'http://other/api/users?sort=name&page=2' })).to.exist
      expect(cassette.find({ method: 'GET', url: 'http://h/api/users?sort=name&page=3' })).to.be.null
      expect(cassette.find({ method: 'GET', url: 'http://h/api/users' })).to.be.null
    })

    it('requires an equal body when the recorded request has one', () => {
      const cassette = new Cassette('x.har', { match: '**' })
      cassette.record({ method: 'POST', url: 'http://h/api/users', headers: { 'content-type': 'application/json' }, postData: '{"name":"a"}' }, json({ id: 1 }))
      cassette.record({ method: 'POST', url: 'http://h/api/users', postData: Buffer.from('{"name":"b"}') }, json({ id: 2 }))
      expect(cassette.responseFor(cassette.find({ method: 'POST', url: 'http://h/api/users', postData: '{"name":"b"}' })).body.toString()).to.equal('{"id":2}')
      expect(cassette.responseFor(cassette.find({ method: 'POST', url: 'http://h/api/users', postData: '{"name":"a"}' })).body.toString()).to.equal('{"id":1}')
      expect(cassette.find({ method: 'POST', url: 'http://h/api/users', postData: '{"name":"c"}' })).to.be.null
      expect(cassette.find({ method: 'POST', url: 'http://h/api/users' })).to.be.null
      expect(cassette.entries[0].request.postData.mimeType).to.equal('application/json')
    })

    it('serves repeated requests in recorded order and then keeps serving the last one', () => {
      const cassette = new Cassette('x.har', { match: '**' })
      cassette.record({ method: 'GET', url: 'http://h/api/counter' }, json({ n: 1 }))
      cassette.record({ method: 'GET', url: 'http://h/api/other' }, json({ other: true }))
      cassette.record({ method: 'GET', url: 'http://h/api/counter' }, json({ n: 2 }))
      const next = () => cassette.responseFor(cassette.find({ method: 'GET', url: 'http://h/api/counter' })).body.toString()
      expect(next()).to.equal('{"n":1}')
      expect(next()).to.equal('{"n":2}')
      expect(next()).to.equal('{"n":2}')
    })
  })

  describe('#record and #responseFor', () => {
    it('stores binary bodies as base64 and returns the same bytes', () => {
      const cassette = new Cassette('x.har', { match: '**' })
      const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0xff, 0x10])
      cassette.record({ method: 'GET', url: 'http://h/img.png' }, { status: 200, headers: [{ name: 'Content-Type', value: 'image/png' }], body: bytes })
      expect(cassette.entries[0].response.content.encoding).to.equal('base64')
      expect(cassette.entries[0].response.content.mimeType).to.equal('image/png')
      expect(cassette.responseFor(cassette.find({ method: 'GET', url: 'http://h/img.png' })).body.equals(bytes)).to.be.true
    })

    it('stores text bodies as text', () => {
      const cassette = new Cassette('x.har', { match: '**' })
      cassette.record({ method: 'GET', url: 'http://h/a' }, json({ ok: 'ü' }))
      expect(cassette.entries[0].response.content.encoding).to.be.undefined
      expect(cassette.entries[0].response.content.text).to.equal('{"ok":"ü"}')
    })

    it('removes content-length, content-encoding and transfer-encoding from replayed headers', () => {
      const cassette = new Cassette('x.har', { match: '**' })
      cassette.record({ method: 'GET', url: 'http://h/a' }, json({ ok: true }, { 'Content-Length': '3', 'Content-Encoding': 'gzip', 'transfer-encoding': 'chunked', 'x-custom': 'yes' }))
      const { status, headers, body } = cassette.responseFor(cassette.entries[0])
      expect(status).to.equal(200)
      expect(headers.map(h => h.name.toLowerCase())).to.have.members(['content-type', 'x-custom'])
      expect(JSON.parse(body.toString())).to.deep.equal({ ok: true })
    })

    it('keeps the recorded status and the redirect location', () => {
      const cassette = new Cassette('x.har', { match: '**' })
      cassette.record({ method: 'GET', url: 'http://h/old' }, { status: 302, statusText: 'Found', headers: { location: '/new' }, body: '' })
      expect(cassette.entries[0].response.redirectURL).to.equal('/new')
      expect(cassette.responseFor(cassette.entries[0]).status).to.equal(302)
    })

    it('lists every value of a repeated header', () => {
      const headers = [{ name: 'Set-Cookie', value: 'a=1' }, { name: 'set-cookie', value: 'b=2' }, { name: 'Vary', value: 'a' }]
      expect(Headers.getAll(headers, 'set-cookie')).to.deep.equal(['a=1', 'b=2'])
      expect(Headers.get(headers, 'set-cookie')).to.equal('a=1')
      expect(Headers.getAll(headers, 'location')).to.deep.equal([])
    })

    it('joins repeated headers into an object', () => {
      expect(Headers.toObject([{ name: 'Set-Cookie', value: 'a=1' }, { name: 'set-cookie', value: 'b=2' }, { name: 'Vary', value: 'a' }, { name: 'vary', value: 'b' }])).to.deep.equal({ 'set-cookie': 'a=1\nb=2', vary: 'a, b' })
    })
  })

  describe('#save and .load', () => {
    it('writes HAR 1.2 that parses back', () => {
      const file = path.join(tmpDir, 'nested', 'suite', 'test.har')
      const cassette = new Cassette(file, { match: '**/api/**' })
      cassette.record({ method: 'GET', url: 'http://h/api/a?x=1', headers: { accept: 'application/json' } }, json({ a: 1 }))
      cassette.record({ method: 'GET', url: 'http://h/api/bin' }, { status: 200, headers: { 'content-type': 'application/octet-stream' }, body: Buffer.from([0, 1, 2, 250]) })
      cassette.save()

      const har = JSON.parse(fs.readFileSync(file, 'utf8'))
      expect(har.log.version).to.equal('1.2')
      expect(har.log.creator.name).to.equal('CodeceptJS')
      expect(har.log.entries).to.have.length(2)
      expect(har.log.entries[0].request.headers).to.deep.equal([{ name: 'accept', value: 'application/json' }])
      expect(har.log.entries[0].request.queryString).to.deep.equal([{ name: 'x', value: '1' }])

      const loaded = Cassette.load(file, { match: '**/api/**' })
      expect(loaded.matches('http://h/api/a')).to.be.true
      expect(JSON.parse(loaded.responseFor(loaded.find({ method: 'GET', url: 'http://other:1/api/a?x=1' })).body.toString())).to.deep.equal({ a: 1 })
      expect([...loaded.responseFor(loaded.find({ method: 'GET', url: 'http://h/api/bin' })).body]).to.deep.equal([0, 1, 2, 250])
    })

    it('reads a HAR recorded by Playwright recordHar with embedded content', () => {
      const cassette = Cassette.load(fixture, { match: '**/api/**' })
      const items = cassette.find({ method: 'GET', url: 'http://localhost:9999/api/items?a=1&b=2' })
      expect(items).to.exist
      const res = cassette.responseFor(items)
      expect(res.status).to.equal(200)
      expect(JSON.parse(res.body.toString()).items).to.deep.equal([1, 2, 3])
      expect(res.headers.find(h => h.name.toLowerCase() === 'content-length')).to.be.undefined

      const pixel = cassette.responseFor(cassette.find({ method: 'GET', url: 'http://localhost:9999/api/pixel' }))
      expect([...pixel.body]).to.deep.equal([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 255])

      const echo = cassette.find({ method: 'POST', url: 'http://localhost:9999/api/echo', postData: '{"name":"x"}' })
      expect(JSON.parse(cassette.responseFor(echo).body.toString())).to.deep.equal({ got: '{"name":"x"}' })
    })

    it('reads bodies stored next to the HAR in a sidecar file', () => {
      const file = path.join(tmpDir, 'sidecar.har')
      fs.writeFileSync(path.join(tmpDir, 'body.json'), '{"side":true}')
      fs.writeFileSync(file, JSON.stringify({ log: { version: '1.2', entries: [{ request: { method: 'GET', url: 'http://h/api/s', headers: [] }, response: { status: 200, headers: [], content: { mimeType: 'application/json', _file: 'body.json' } } }] } }))
      const cassette = Cassette.load(file, { match: '**' })
      expect(cassette.responseFor(cassette.find({ method: 'GET', url: 'http://h/api/s' })).body.toString()).to.equal('{"side":true}')
    })
  })

  describe('#miss', () => {
    it('names the request, the file and the hint', () => {
      const cassette = new Cassette('/c/t.har', { match: '**' })
      cassette.hint = 'Re-record it'
      expect(cassette.miss({ method: 'post', url: 'http://h/api/x' })).to.equal('No cassette entry for POST http://h/api/x in /c/t.har. Re-record it')
      expect(cassette.misses).to.have.length(1)
    })
  })
})
