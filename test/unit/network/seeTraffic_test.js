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
