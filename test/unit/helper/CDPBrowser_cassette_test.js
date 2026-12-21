import { expect } from 'chai'
import CDPBrowser from '../../../lib/helper/CDPBrowser.js'
import Cassette from '../../../lib/helper/network/cassette.js'

const API = 'http://localhost/api/users'

function createHelper(mode, cassette) {
  const helper = new CDPBrowser({ url: 'http://localhost' })
  const sent = []
  helper.cdp = {
    send: (method, params, sessionId) => {
      sent.push({ method, params, sessionId })
      return Promise.resolve({})
    },
  }
  helper.debugSection = () => {}
  helper._useCassette(cassette, mode)
  return { helper, sent }
}

const request = { requestId: 'r1', request: { method: 'GET', url: API, headers: {} } }

describe('CDPBrowser cassette', () => {
  it('answers a recorded request from the cassette in replay', async () => {
    const cassette = new Cassette('c.har', { match: '**/api/**' })
    cassette.record({ method: 'GET', url: API }, { status: 200, headers: { 'content-type': 'text/plain' }, body: 'hello' })
    const { helper, sent } = createHelper('replay', cassette)

    await helper._onRequestPaused(request, 'session')

    expect(sent).to.have.length(1)
    expect(sent[0].method).to.equal('Fetch.fulfillRequest')
    expect(sent[0].params.responseCode).to.equal(200)
    expect(Buffer.from(sent[0].params.body, 'base64').toString()).to.equal('hello')
    expect(sent[0].sessionId).to.equal('session')
  })

  it('continues the liveAfter request and everything after it in replay', async () => {
    const cassette = new Cassette('c.har', { match: '**/api/**', liveAfter: 'POST /api/users' })
    cassette.record({ method: 'GET', url: API }, { status: 200, headers: {}, body: 'recorded' })
    const { helper, sent } = createHelper('replay', cassette)

    await helper._onRequestPaused(request, 'session')
    await helper._onRequestPaused({ requestId: 'r2', request: { method: 'POST', url: API, headers: {} } }, 'session')
    await helper._onRequestPaused({ requestId: 'r3', request: { method: 'GET', url: API, headers: {} } }, 'session')

    expect(sent.map(s => s.method)).to.eql(['Fetch.fulfillRequest', 'Fetch.continueRequest', 'Fetch.continueRequest'])
  })

  it('records only the requests made before the liveAfter request', async () => {
    const cassette = new Cassette('c.har', { match: '**/api/**', liveAfter: 'POST /api/users' })
    const { helper } = createHelper('record', cassette)
    const response = { responseStatusCode: 200, responseHeaders: [] }

    await helper._onRequestPaused(request, 'session')
    await helper._onRequestPaused({ requestId: 'r2', request: { method: 'POST', url: API, headers: {} } }, 'session')
    await helper._onRequestPaused({ ...request, ...response }, 'session')
    await helper._onRequestPaused({ requestId: 'r2', request: { method: 'POST', url: API, headers: {} }, ...response }, 'session')
    await helper._onRequestPaused({ requestId: 'r3', request: { method: 'GET', url: API, headers: {} } }, 'session')
    await helper._onRequestPaused({ requestId: 'r3', request: { method: 'GET', url: API, headers: {} }, ...response }, 'session')

    expect(cassette.entries.map(e => e.request.method)).to.eql(['GET'])
  })

  it('fails a request in replay instead of sending it to the network when the cassette throws', async () => {
    const cassette = new Cassette('c.har', { match: '**/api/**' })
    cassette.find = () => {
      throw new Error('cassette broken')
    }
    const { helper, sent } = createHelper('replay', cassette)

    await helper._onRequestPaused(request, 'session')

    expect(sent.map(s => s.method)).to.eql(['Fetch.failRequest'])
    expect(sent[0].params).to.eql({ requestId: 'r1', errorReason: 'Failed' })
  })

  it('continues a request in record when the cassette throws', async () => {
    const cassette = new Cassette('c.har', { match: '**/api/**' })
    cassette.matches = () => {
      throw new Error('cassette broken')
    }
    const { helper, sent } = createHelper('record', cassette)

    await helper._onRequestPaused(request, 'session')

    expect(sent.map(s => s.method)).to.eql(['Fetch.continueRequest'])
  })
})
