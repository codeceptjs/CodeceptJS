import assert from 'node:assert/strict'
import sinon from 'sinon'
import { seeTraffic } from '../../../lib/helper/network/actions.js'

describe('seeTraffic', () => {
  const url = 'https://example.test/pongs'
  const request = (requestPostData, page = 1) => ({ url: `${url}?page=${page}`, requestPostData })
  const check = (requests, options) => seeTraffic.call({ recordedAtLeastOnce: true, requests }, { name: 'pongs', url, timeout: 0, ...options })

  it('checks the expected fields in a JSON body, including array order', async () => {
    const requests = [request('{"pongs":["top","side"],"keywords":[],"extra":true}')]
    await check(requests, { requestPostData: { pongs: ['top', 'side'], keywords: [] } })
    await assert.rejects(check(requests, { requestPostData: { pongs: ['side', 'top'] } }), /post data did not match/)
    await assert.rejects(check(requests, { requestPostData: { missing: undefined } }), /key not found/)
  })

  describe('query parameters', () => {
    const checkQuery = (query, parameters) => check([{ url: `${url}?${query}` }], { parameters })

    const cases = [
      ['a value that contains =', 'token=abc==', { token: 'abc==' }],
      ['a value that contains ?', 'next=/login?from=home', { next: '/login?from=home' }],
      ['an encoded name', 'filter%5Bname%5D=bob', { 'filter[name]': 'bob' }],
      ['a parameter without a value', 'debug&page=1', { debug: '', page: '1' }],
      ['a value with a % that is not an escape', 'discount=100%&page=1', { discount: '100%', page: '1' }],
      ['the last parameter before a fragment', 'page=1#top', { page: '1' }],
      ['an encoded value', 'name=J%C3%BCrgen%20%26%20co', { name: 'Jürgen & co' }],
    ]

    it('matches numbers and booleans', async () => {
      await checkQuery('page=1&archived=false', { page: 1, archived: false })
      await assert.rejects(checkQuery('page=1', { page: 2 }), /query parameters did not match/)
    })

    it('fails when the expected value is null', async () => {
      await assert.rejects(checkQuery('page=1', { page: null }), /query parameters did not match/)
    })

    for (const [name, query, parameters] of cases) {
      it(`matches ${name}`, () => checkQuery(query, parameters))
    }

    it('fails when the part of a value after = differs', async () => {
      await assert.rejects(checkQuery('token=abc=1', { token: 'abc=2' }), /query parameters did not match/)
    })

    it('does not find a parameter in a url without a query string', async () => {
      await assert.rejects(check([{ url }], { parameters: { page: '1' } }), /page = "1" .*parameter not found in request/)
      await assert.rejects(check([{ url: `${url}#/list?page=1` }], { parameters: { page: '1' } }), /page = "1" .*parameter not found in request/)
    })

    it('matches a url without a query string when no parameters are expected', () => check([{ url }]))
  })

  it('requires query and body fields to match the same request', async () => {
    const options = { parameters: { page: '1' }, requestPostData: { id: 7 } }
    const wrongQuery = request({ id: 7 }, 2)
    const wrongBody = request({ id: '7' })
    await assert.rejects(check([wrongQuery], options), /query parameters did not match/)
    await assert.rejects(check([wrongBody, wrongQuery], options), /post data did not match/)
    await check([wrongBody, wrongQuery, request({ id: 7 })], options)
  })

  it('rejects missing or malformed bodies even when the URL contains the expected field', async () => {
    for (const body of [undefined, 'invalid JSON']) {
      await assert.rejects(check([request(body)], { requestPostData: { page: '1' } }), /post data did not match/)
    }
  })

  it('supports parsed bodies with null, nested objects and base64 expectations', async () => {
    const requests = [request({ value: null, profile: { name: 'Sam' }, token: 'aGk=' })]
    await check(requests, { requestPostData: { value: null, profile: { name: 'Sam' }, token: { base64: 'hi' } } })
    await assert.rejects(check(requests, { requestPostData: { value: { base64: 'hi' } } }), /post data did not match/)
  })

  describe('timeout', () => {
    let clock

    beforeEach(() => {
      clock = sinon.useFakeTimers()
    })

    afterEach(() => clock.restore())

    it('fails after the given number of seconds', async () => {
      let error
      check([], { timeout: 3 }).catch(err => (error = err))
      await clock.tickAsync(2999)
      assert.equal(error, undefined)
      await clock.tickAsync(1)
      assert.match(error.message, /not found in recorded traffic within 3 seconds/)
    })

    it('passes when the request is recorded before the timeout', async () => {
      const requests = []
      const result = check(requests, { timeout: 3 })
      await clock.tickAsync(2600)
      requests.push(request())
      await clock.tickAsync(400)
      assert.equal(await result, true)
    })
  })
})
