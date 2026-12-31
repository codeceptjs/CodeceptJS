import { minimatch } from 'minimatch'
import output from '../../output.js'

export const SOCKET_OUT = '__codeceptSocketOut'
const SOCKET_IN = '__codeceptSocketIn'
const ANSWER_HANDLED_MS = 30
const REPLY_MS = 100
const SKIPPED_MS = 120
const SETTLE_MS = 2000

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Runs in the page before its scripts, so it can't use anything of this file.
 */
function pageSockets({ mode, covered, outName, inName }) {
  const Native = window.WebSocket
  if (!Native || window[inName]) return
  const patterns = covered.map(([source, flags]) => new RegExp(source, flags))
  const prefix = Math.random().toString(36).slice(2)
  const replayed = new Map()
  let count = 0

  const tell = message => window[outName](JSON.stringify(message))
  const hrefOf = url => new URL(url, location.href).href.replace(/^http/, 'ws')

  const pack = async data => {
    if (typeof data === 'string') return { opcode: 1, data }
    if (data instanceof Blob) data = await data.arrayBuffer()
    const bytes = ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : new Uint8Array(data)
    let text = ''
    for (const byte of bytes) text += String.fromCharCode(byte)
    return { opcode: 2, data: btoa(text) }
  }

  const reporter = id => {
    let tail = Promise.resolve()
    return (type, data) => {
      const packed = pack(data)
      tail = tail.then(async () => tell({ id, type, ...(await packed) }))
    }
  }

  const record = socket => {
    const id = `${prefix}-${++count}`
    const report = reporter(id)
    const { send, close } = socket
    let closing = false
    tell({ id, type: 'open', url: socket.url })
    socket.addEventListener('open', () => tell({ id, type: 'opened', protocol: socket.protocol }))
    socket.addEventListener('message', event => report('receive', event.data))
    socket.addEventListener('close', ({ code, reason }) => closing || tell({ id, type: 'close', code, reason }))
    socket.send = function (data) {
      send.call(this, data)
      report('send', data)
    }
    socket.close = function (...args) {
      closing = true
      return close.apply(this, args)
    }
    return socket
  }

  class ReplayedSocket extends EventTarget {
    constructor(url) {
      super()
      const id = `${prefix}-${++count}`
      const own = { url, readyState: 0, protocol: '', extensions: '', bufferedAmount: 0, binaryType: 'blob', onopen: null, onmessage: null, onerror: null, onclose: null }
      for (const [name, value] of Object.entries(own)) Object.defineProperty(this, name, { value, writable: true, enumerable: true })
      Object.defineProperty(this, 'report', { value: reporter(id) })
      replayed.set(id, this)
      tell({ id, type: 'open', url })
    }

    send(data) {
      if (this.readyState === 0) throw new DOMException("Failed to execute 'send' on 'WebSocket': Still in CONNECTING state.", 'InvalidStateError')
      if (this.readyState === 1) this.report('send', data)
    }

    close(code = 1005, reason = '') {
      if (this.readyState > 1) return
      this.readyState = 2
      setTimeout(() => take(this, { type: 'close', code, reason }))
    }
  }
  Object.setPrototypeOf(ReplayedSocket.prototype, Native.prototype)

  const fire = (socket, event) => {
    const handler = socket[`on${event.type}`]
    if (typeof handler === 'function') handler.call(socket, event)
    socket.dispatchEvent(event)
  }

  const unpack = (socket, { opcode, data }) => {
    if (opcode !== 2) return data
    const { buffer } = Uint8Array.from(atob(data), char => char.charCodeAt(0))
    return socket.binaryType === 'arraybuffer' ? buffer : new Blob([buffer])
  }

  const take = (socket, message) => {
    if (message.type === 'open' && socket.readyState === 0) {
      socket.readyState = 1
      socket.protocol = message.protocol
      return fire(socket, new Event('open'))
    }
    if (message.type === 'receive' && socket.readyState === 1) {
      return fire(socket, new MessageEvent('message', { data: unpack(socket, message), origin: new URL(socket.url).origin }))
    }
    if (message.type !== 'close' || socket.readyState === 3) return
    const { code, reason } = message
    socket.readyState = 3
    if (code === 1006) fire(socket, new Event('error'))
    fire(socket, new CloseEvent('close', { code, reason, wasClean: code !== 1006 }))
  }

  Object.defineProperty(window, inName, { value: message => take(replayed.get(message.id), message) })
  window.WebSocket = new Proxy(Native, {
    construct(target, args, newTarget) {
      const url = hrefOf(args[0])
      if (!patterns.some(pattern => pattern.test(url))) return Reflect.construct(target, args, newTarget)
      return mode === 'replay' ? new ReplayedSocket(url) : record(Reflect.construct(target, args, newTarget))
    },
  })
}

const escape = text => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')

/**
 * Records WebSocket messages of pages into a cassette, or plays them back.
 *
 * A message is played back when the page has sent what it had sent before that message in the recording,
 * and all HTTP requests that had started before it are answered. A message that the page had sent again
 * because no answer came is not waited for: in replay the answer comes at once.
 */
export default class CassetteSockets {
  /**
   * @param {Cassette} cassette
   * @param {string} mode `record` or `replay`
   * @param {boolean|string|RegExp|Array} [match] sockets to cover, `true` for all. In replay those in the cassette by default
   */
  constructor(cassette, mode, match) {
    this.cassette = cassette
    this.mode = mode
    this.covered = CassetteSockets.patterns(match) || cassette.socketEntries.map(({ request }) => new RegExp(`^wss?://[^/]+${escape(new URL(request.url).pathname)}(\\?|$)`))
    this.recorded = new Map()
    this.players = new Map()
    this.waiters = []
    this.answered = new Set()
    this.answeredAt = 0
    cassette.onAnswer = entry => this.requestAnswered(entry)
  }

  static patterns(match) {
    if (match === true) return [/^/]
    if (!match) return null
    return [].concat(match).map(pattern => (pattern instanceof RegExp ? pattern : minimatch.makeRe(String(pattern), { dot: true })))
  }

  get script() {
    // With the flags g and y a pattern remembers where it has stopped
    const covered = this.covered.map(({ source, flags }) => [source, flags.replace(/[gy]/g, '')])
    return `(${pageSockets})(${JSON.stringify({ mode: this.mode, covered, outName: SOCKET_OUT, inName: SOCKET_IN })})`
  }

  static expression(message) {
    return `window[${JSON.stringify(SOCKET_IN)}](${JSON.stringify(message)})`
  }

  /**
   * @param {string} payload what the page has told
   * @param {function(string): Promise} evaluate runs an expression in the frame of the socket
   */
  receive(payload, evaluate) {
    const { id, ...message } = JSON.parse(payload)
    if (this.mode === 'record') return this.record(id, message)
    if (message.type === 'open') return this.play(id, message.url, evaluate)
    const player = this.players.get(id)
    if (message.type !== 'send' || !player) return
    player.inbox.push(message.data)
    this.check()
  }

  record(id, { type, url, protocol, opcode, data, code, reason }) {
    if (type === 'open') {
      this.recorded.set(id, this.cassette.recordSocket(url))
      return
    }
    const entry = this.recorded.get(id)
    const time = Date.now() / 1000
    if (!entry) return
    if (type === 'opened') entry._webSocketProtocol = protocol
    else if (type === 'close') entry._webSocketClose = { time, code, reason }
    else entry._webSocketMessages.push({ type, time, opcode, data })
  }

  async play(id, url, evaluate) {
    const player = { inbox: [], seen: new Set(), told: 0, waitsFor: null }
    const push = async message => {
      await evaluate(CassetteSockets.expression({ id, ...message }))
      player.told = Date.now()
    }
    const entry = this.cassette.findSocket(url)
    if (!entry) {
      output.error(this.cassette.miss({ method: 'WebSocket', url }))
      return push({ type: 'close', code: 1006, reason: '' }).catch(() => {})
    }

    this.players.set(id, player)
    const { _webSocketMessages: messages = [], _webSocketClose: closed, _webSocketProtocol: protocol = '' } = entry
    const unanswered = new Set()
    try {
      await push({ type: 'open', protocol })
      for (const { type, time, opcode, data } of messages) {
        if (type === 'send') {
          if (unanswered.has(data)) continue
          unanswered.add(data)
          await this.until(player, 'send', () => CassetteSockets.hasSent(player, data))
          continue
        }
        unanswered.clear()
        await this.until(player, 'request', () => this.isDue(time))
        await sleep(Math.max(0, this.answeredAt + ANSWER_HANDLED_MS - Date.now()))
        await push({ type, opcode, data })
      }
      if (!closed) return
      await this.until(player, 'request', () => this.isDue(closed.time))
      await push({ ...closed, type: 'close' })
    } catch (err) {
      output.debug(`vcr: stopped replaying ${url}: ${err.message}`)
    } finally {
      player.waitsFor = 'nothing'
    }
  }

  static hasSent({ inbox, seen }, expected) {
    while (inbox.length) {
      const data = inbox.shift()
      const isRepeated = data !== expected && seen.has(data)
      seen.add(data)
      if (!isRepeated) return true
    }
    return false
  }

  isDue(time) {
    const startedBefore = ({ startedDateTime }) => Date.parse(startedDateTime) <= time * 1000
    const { entries } = this.cassette
    if (entries.every(entry => !startedBefore(entry) || this.answered.has(entry))) return true
    // A request of the recording may never come. It is skipped when a later one was answered.
    const isPast = entries.some(entry => !startedBefore(entry) && this.answered.has(entry))
    return isPast && Date.now() - this.answeredAt >= SKIPPED_MS
  }

  requestAnswered(entry) {
    this.answered.add(entry)
    this.answeredAt = Date.now()
    this.check()
    setTimeout(() => this.check(), SKIPPED_MS + 10).unref?.()
  }

  until(player, waitsFor, condition) {
    if (condition()) return
    player.waitsFor = waitsFor
    return new Promise(resolve => {
      this.waiters.push({
        condition,
        resolve: () => {
          player.waitsFor = null
          resolve()
        },
      })
    })
  }

  check() {
    const ready = this.waiters.filter(waiter => waiter.condition())
    this.waiters = this.waiters.filter(waiter => !ready.includes(waiter))
    ready.forEach(waiter => waiter.resolve())
  }

  /**
   * Resolves when pages got every message that is due, so the next step meets the page as it was in the recording.
   */
  async settle() {
    if (this.mode !== 'replay') return
    const isBusy = ({ waitsFor, told }) => {
      if (waitsFor === 'send') return Date.now() - told < REPLY_MS
      if (waitsFor === 'request') return Date.now() - this.answeredAt < REPLY_MS
      return !waitsFor
    }
    const deadline = Date.now() + SETTLE_MS
    while ([...this.players.values()].some(isBusy) && Date.now() < deadline) await sleep(5)
  }
}
