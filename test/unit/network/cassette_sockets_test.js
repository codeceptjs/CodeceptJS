import { expect } from 'chai'
import fs from 'fs'
import os from 'os'
import path from 'path'

import Cassette from '../../../lib/helper/network/cassette.js'
import CassetteSockets, { SOCKET_OUT } from '../../../lib/helper/network/cassette_sockets.js'
import output from '../../../lib/output.js'

const URL_OF_SOCKET = 'wss://app.io/cable'
const API = 'https://app.io/api/runs'
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

class FakeCloseEvent extends Event {
  constructor(type, init) {
    super(type)
    Object.assign(this, init)
  }
}

class FakeSocket extends EventTarget {
  constructor(url) {
    super()
    Object.assign(this, { url, protocol: 'v1', sent: [] })
    FakeSocket.last = this
  }
  send(data) {
    this.sent.push(data)
  }
  close() {}
}

function openPage(sockets) {
  const evaluate = async expression => {
    await sleep(0)
    return new Function('window', `return ${expression}`)(window)
  }
  const window = { WebSocket: FakeSocket, [SOCKET_OUT]: payload => sockets.receive(payload, evaluate) }
  new Function('window', 'location', 'CloseEvent', sockets.script)(window, { href: 'https://app.io/' }, FakeCloseEvent)
  return window
}

function listen(socket) {
  const got = []
  socket.onopen = () => got.push('open')
  socket.onmessage = ({ data }) => got.push(data)
  socket.onerror = () => got.push('error')
  socket.onclose = ({ code }) => got.push(`close ${code}`)
  return got
}

function recorded(messages, { requests = [], closed } = {}) {
  const cassette = new Cassette('c.har', { match: '**/api/**' })
  for (const [url, startedAt] of requests) cassette.record({ url, startedAt }, { status: 200, body: '' })
  const entry = cassette.recordSocket(URL_OF_SOCKET)
  entry._webSocketMessages = messages.map(([type, data, time = 1]) => ({ type, time, opcode: 1, data }))
  if (closed) entry._webSocketClose = closed
  return cassette
}

function replay(cassette) {
  const sockets = new CassetteSockets(cassette, 'replay')
  const socket = new (openPage(sockets).WebSocket)(URL_OF_SOCKET)
  return { sockets, socket, got: listen(socket) }
}

describe('CassetteSockets', () => {
  describe('record', () => {
    it('stores messages of both directions in their order and leaves the socket working', async () => {
      const cassette = new Cassette('c.har')
      const socket = new (openPage(new CassetteSockets(cassette, 'record', true)).WebSocket)(URL_OF_SOCKET)
      socket.dispatchEvent(new Event('open'))
      socket.send('hello')
      socket.dispatchEvent(new MessageEvent('message', { data: 'hi' }))
      socket.send(new Uint8Array([0, 255]))
      await sleep(5)

      const [entry] = cassette.socketEntries
      expect(entry._webSocketMessages.map(({ type, opcode, data }) => [type, opcode, data])).to.eql([
        ['send', 1, 'hello'],
        ['receive', 1, 'hi'],
        ['send', 2, 'AP8='],
      ])
      expect(entry._webSocketProtocol).to.equal('v1')
      expect(FakeSocket.last.sent[0]).to.equal('hello')
    })

    it('leaves out sockets that the pattern does not match', () => {
      const cassette = new Cassette('c.har')
      const window = openPage(new CassetteSockets(cassette, 'record', '**/cable'))
      new window.WebSocket('wss://app.io/chat')
      new window.WebSocket(URL_OF_SOCKET)
      expect(cassette.socketEntries.map(e => e.request.url)).to.eql([URL_OF_SOCKET])
    })

    it('covers every socket of a global RegExp', () => {
      const cassette = new Cassette('c.har')
      const window = openPage(new CassetteSockets(cassette, 'record', /cable/g))
      new window.WebSocket(URL_OF_SOCKET)
      new window.WebSocket(URL_OF_SOCKET)
      expect(cassette.socketEntries).to.have.length(2)
    })
  })

  describe('HAR', () => {
    it('keeps sockets apart from requests after saving and loading', () => {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'codeceptjs-sockets-'))
      try {
        const cassette = recorded([['receive', 'hi']], { requests: [[API, 1]] })
        cassette.file = path.join(dir, 'c.har')
        cassette.save()
        const loaded = Cassette.load(cassette.file, { match: '**' })
        expect(loaded.entries.map(e => e.request.url)).to.eql([API])
        expect(loaded.socketEntries[0]._webSocketMessages).to.eql([{ type: 'receive', time: 1, opcode: 1, data: 'hi' }])
        expect(loaded.find({ url: 'https://app.io/cable' })).to.equal(null)
      } finally {
        fs.rmSync(dir, { recursive: true, force: true })
      }
    })
  })

  describe('replay', () => {
    it('answers without opening a socket, after the page has sent its message', async () => {
      FakeSocket.last = null
      const { socket, got } = replay(recorded([['receive', 'welcome'], ['send', 'subscribe'], ['receive', 'confirmed']]))
      await sleep(50)
      expect(got).to.eql(['open', 'welcome'])
      socket.send('subscribe')
      await sleep(50)
      expect(got).to.eql(['open', 'welcome', 'confirmed'])
      expect(FakeSocket.last).to.equal(null)
      expect(socket).to.be.instanceOf(FakeSocket)
    })

    it('keeps a message back until the requests that had started before it are answered', async () => {
      const cassette = recorded([['receive', 'progress', 2]], { requests: [[API, 1000], [`${API}/1`, 3000]] })
      const { got } = replay(cassette)
      await sleep(50)
      expect(got).to.eql(['open'])
      cassette.find({ url: API })
      await sleep(80)
      expect(got).to.eql(['open', 'progress'])
    })

    it('does not wait for a recorded request that never comes when a later one was answered', async () => {
      const cassette = recorded([['receive', 'progress', 2]], { requests: [[`${API}?skipped=1`, 1000], [`${API}/1`, 3000]] })
      const { got } = replay(cassette)
      cassette.find({ url: `${API}/1` })
      await sleep(250)
      expect(got).to.eql(['open', 'progress'])
    })

    it('does not wait for a message that was sent again because no answer came', async () => {
      const { socket, got } = replay(recorded([['send', 'a'], ['send', 'b'], ['send', 'a'], ['send', 'b'], ['receive', 'confirmed'], ['send', 'c'], ['receive', 'done']]))
      await sleep(20)
      socket.send('a')
      socket.send('b')
      await sleep(50)
      expect(got).to.eql(['open', 'confirmed'])
      socket.send('a')
      await sleep(50)
      expect(got).to.eql(['open', 'confirmed'])
      socket.send('c')
      await sleep(50)
      expect(got).to.eql(['open', 'confirmed', 'done'])
    })

    it('settles when every message that is due was delivered', async () => {
      const { sockets, socket, got } = replay(recorded([['receive', 'welcome'], ['send', 'subscribe'], ['receive', 'confirmed']]))
      socket.addEventListener('message', ({ data }) => data === 'welcome' && setTimeout(() => socket.send('subscribe'), 20))
      await sockets.settle()
      expect(got).to.eql(['open', 'welcome', 'confirmed'])
    })

    it('closes the socket as the server had closed it', async () => {
      const { got } = replay(recorded([['receive', 'bye']], { closed: { time: 1, code: 4000, reason: 'done' } }))
      await sleep(80)
      expect(got).to.eql(['open', 'bye', 'close 4000'])
    })

    it('fails a socket that is not in the cassette', async () => {
      const cassette = new Cassette('c.har')
      const { error } = output
      output.error = () => {}
      try {
        const socket = new (openPage(new CassetteSockets(cassette, 'replay', true)).WebSocket)(URL_OF_SOCKET)
        const got = listen(socket)
        await sleep(20)
        expect(got).to.eql(['error', 'close 1006'])
        expect(cassette.misses[0]).to.include(`WEBSOCKET ${URL_OF_SOCKET}`)
      } finally {
        output.error = error
      }
    })
  })
})
