import { createHash } from 'crypto'
import fs from 'fs'
import path from 'path'

import Container from '../container.js'
import event from '../event.js'
import output from '../output.js'
import recorder from '../recorder.js'
import store from '../store.js'
import { clearString } from '../utils.js'
import Cassette from '../helper/network/cassette.js'
import CassetteSockets from '../helper/network/cassette_sockets.js'
import { parsePluginArgs } from '../utils/pluginParser.js'

const defaultConfig = {
  mode: 'auto',
  dir: './cassettes',
}

const MODES = ['auto', 'record', 'replay']
const FAILED_DIR = 'failed-cassettes'
const MAX_NAME_LENGTH = 100

/**
 * Records HTTP traffic of a test into a cassette and replays it on later runs, so tests run
 * against recorded responses instead of a live backend.
 *
 * One cassette per test is stored as a self-contained [HAR 1.2](http://www.softwareishard.com/blog/har-12-spec/)
 * file at `<dir>/<suite title>/<test title>.har` with response bodies embedded. Cassettes are meant to be committed.
 * A title longer than 100 characters is cut and gets a hash of the full title, so tests that differ only at the end of
 * the title, like the rows of a `Data()` table, keep separate cassettes.
 * Only requests whose URL matches `match` go through the cassette; everything else hits the network untouched.
 *
 * Works with these helpers, all sharing the same cassette format and matching rules, so a cassette
 * recorded with one helper replays with another:
 *
 * * **Playwright** — page traffic (`fetch`, XHR, documents, assets) routed via `browserContext.route`.
 *   Node-side `page.request` / `browserContext.request` calls are not covered.
 * * **CDPBrowser** and its subclasses (`Lightpanda`, `Obscura`, `Moli`, `BloodBrowser`, `Kitesurf`) — page traffic intercepted with the CDP `Fetch` domain.
 * * **REST** and **GraphQL** — requests sent by the helper.
 *
 * Requests are matched by method, path and query string (query parameter order does not matter).
 * The origin is ignored, so a cassette keeps working when host or port change. When a recorded request
 * has a body, the body must be equal too. Several identical requests are answered in recorded order;
 * after the last one, the last response keeps being served.
 *
 * In replay, a matching request without a cassette entry is never sent to the network: it fails
 * as a network error and the missing method and URL are printed.
 *
 * #### Configuration
 *
 * ```js
 * plugins: {
 *   vcr: {
 *     enabled: true,
 *     match: '**\/api/**',
 *   }
 * }
 * ```
 *
 * Options:
 *
 * * `match`: glob string, RegExp, or an array of them, tested against the full request URL.
 *   Globs follow [minimatch](https://github.com/isaacs/minimatch) rules: `**` matches any number of path segments, `*` matches within one segment.
 * * `mode`: one of
 *   * **auto** — replay when the test's cassette exists, record when it does not (default)
 *   * **record** — always send requests to the network and overwrite the cassette
 *   * **replay** — never send matching requests to the network
 * * `dir`: directory for cassettes, relative to the config file. Default: `./cassettes`.
 * * `liveAfter`: request after which the cassette is switched off for the rest of the test, see below.
 * * `websocket`: set to `true` to record WebSocket messages too, or to a glob or RegExp of socket URLs, see below. Default: `false`.
 * * `on`: set to `fail` to record every test and keep only the cassettes of failed ones, see below.
 *
 * Without `match` in the config no test uses a cassette unless it sets its own.
 *
 * #### Per-test settings
 *
 * A scenario overrides `match`, `mode`, `websocket` and `liveAfter` in its options, or opts out with `vcr: false`:
 *
 * ```js
 * Scenario('discounts', { vcr: { match: '**\/api/products/**' } }, ({ I }) => {
 *   // products are replayed, every other request is live
 * })
 *
 * Scenario('payment', { vcr: false }, ({ I }) => {})
 * ```
 *
 * #### Replay preconditions, test the rest live
 *
 * `liveAfter` replays a test up to one request and runs everything from that request on against the
 * real backend. It takes `'METHOD glob'`, where a glob starting with `/` is tested against the path
 * and any other glob against the full URL, or `'mutation'` for the first matching request that is not
 * `GET`, `HEAD` or `OPTIONS`:
 *
 * ```js
 * Scenario('add a product', { vcr: { liveAfter: 'POST /api/products' } }, ({ I }) => {
 *   I.amOnPage('/products')        // list answered from the cassette
 *   I.click('Add product')         // POST /api/products is sent to the backend
 *   I.see('New product')           // and so is every request after it
 * })
 * ```
 *
 * The request that triggers the switch is sent live and is not recorded, so the cassette holds only
 * the preconditions. The live requests run against the real backend, so everything the replayed part
 * showed (session, ids, records) has to exist there. `store.vcr.live` turns `true` after the switch.
 *
 * A cassette is saved only when the test passes, so a failed run never leaves a partial cassette behind.
 *
 * #### WebSockets
 *
 * With `websocket` the messages of a page's WebSockets are recorded into the same cassette:
 *
 * ```
 * npx codeceptjs run -p vcr:mode=record:websocket=true
 * ```
 *
 * `match` does not apply to sockets. To cover some of them, pass a pattern: `websocket: '**\/cable'`.
 *
 * Replay needs no option: sockets found in the cassette are played back and never reach the network. A message is played
 * back when the page has sent what it had sent before it in the recording, and the HTTP requests that had started before it
 * are answered. Delays between messages are not kept, and what the page sends is not compared with the recording.
 *
 * Works with **Playwright** and with **CDPBrowser** and its subclasses. Sockets opened by workers are not covered,
 * and sockets stay live in a test with `liveAfter`.
 *
 * #### Replay a failed run
 *
 * With `on=fail` every test runs against the network, and the traffic of a test is kept only when it fails:
 *
 * ```
 * npx codeceptjs run -p vcr:on=fail
 * ```
 *
 * Recordings of failed tests are saved to `<output>/failed-cassettes`, apart from the cassettes in `dir`.
 * Other runs and retries never read them. A recording is replayed only when both options are set on the command line:
 *
 * ```
 * npx codeceptjs run --grep "checkout" -p vcr:on=fail:mode=replay
 * ```
 *
 * If the test fails again on replay but passes live, the recorded responses caused the failure.
 *
 * With `on=fail` the plugin ignores `dir`, `liveAfter`, and `mode` set in the config or in a scenario.
 * Responses are replayed without their original delays, and a response that did not arrive before the test
 * failed is not in the recording.
 *
 * #### Generated test data
 *
 * A replay must send the same requests as the recording. Tests that generate random names, emails or ids
 * send different requests on every run and get no match. While a test runs, the plugin publishes its state as
 * `store.vcr`: `{ mode: 'record' | 'replay', file, live }`, a new object for every cassette, `null` otherwise.
 * Use it to derive generated values from the cassette instead of a random source, and to skip
 * cleanup of data that a replay never created:
 *
 * ```js
 * import { store } from 'codeceptjs'
 *
 * let cassette, count
 *
 * function uniqueName() {
 *   if (!store.vcr) return `user-${randomUUID().slice(0, 6)}`
 *   if (cassette !== store.vcr) [cassette, count] = [store.vcr, 0]
 *   return `user-${++count}`
 * }
 * ```
 *
 * CLI examples:
 *
 * ```
 * npx codeceptjs run -p vcr:mode=record
 * npx codeceptjs run -p vcr:mode=record:websocket=true
 * npx codeceptjs run -p vcr:mode=replay
 * npx codeceptjs run -p vcr:on=fail
 * ```
 */
export default function (config = {}) {
  const cliArgs = parsePluginArgs(config._args)
  const options = { ...defaultConfig, ...config, ...cliArgs }

  if (!MODES.includes(options.mode)) {
    output.error(`vcr: unknown mode="${options.mode}". Valid: ${MODES.join(', ')}`)
    return
  }

  if (options.on && options.on !== 'fail') {
    output.error(`vcr: unknown on="${options.on}". Valid: fail`)
    return
  }

  const onFail = options.on === 'fail' && {
    dir: path.join(store.outputDir, FAILED_DIR),
    mode: cliArgs.mode === 'replay' ? 'replay' : 'record',
    liveAfter: null,
  }

  const state = { cassette: null, mode: null, passed: false, failed: false }

  event.dispatcher.on(event.test.before, test => {
    const own = test.opts?.vcr
    if (own === false) return
    const { match, liveAfter, websocket, mode: wanted } = { ...options, ...own, ...onFail }
    if (!match) return
    if (!MODES.includes(wanted)) {
      output.error(`vcr: unknown mode="${wanted}" in "${test.title}". Valid: ${MODES.join(', ')}`)
      return
    }
    const file = cassettePath(test, { ...options, ...onFail })
    const mode = resolveMode(wanted, file)
    const cassette = mode === 'replay' && fs.existsSync(file) ? Cassette.load(file, { match, liveAfter }) : new Cassette(file, { match, liveAfter })
    cassette.hint = `Re-record with: npx codeceptjs run -p vcr:${onFail ? 'on=fail' : 'mode=record'}`
    cassette.onLive = request => output.debug(`vcr: live after ${request.method} ${request.url}`)
    const hasSockets = websocket || (mode === 'replay' && cassette.socketEntries.length)
    if (hasSockets && websocket !== false && !liveAfter) cassette.sockets = new CassetteSockets(cassette, mode, websocket)
    state.cassette = cassette
    state.mode = mode
    state.passed = false
    state.failed = false
    store.vcr = {
      mode,
      file,
      get live() {
        return cassette.live
      },
    }
    output.debug(mode === 'record' ? `vcr: recording → ${file}` : `vcr: replaying ← ${file}`)
    forEachHelper(helper => helper._useCassette(cassette, mode))
  })

  event.dispatcher.on(event.step.before, () => {
    const sockets = state.mode === 'replay' && state.cassette?.sockets
    if (sockets) recorder.add('vcr:sockets', () => sockets.settle(), false, false)
  })

  event.dispatcher.on(event.test.passed, () => {
    state.passed = true
  })

  event.dispatcher.on(event.test.failed, () => {
    state.failed = true
  })

  event.dispatcher.on(event.test.after, test => {
    const { cassette, mode, passed, failed } = state
    if (!cassette) return
    state.cassette = null
    recorder.add('vcr:eject', () => {
      if (mode === 'record' && (onFail ? failed : passed && !failed)) {
        try {
          cassette.save()
          if (onFail) test.artifacts = Object.assign(test.artifacts || {}, { cassette: cassette.file })
          output.debug(`vcr: saved ${cassette.entries.length} requests and ${cassette.socketEntries.length} sockets → ${cassette.file}`)
        } catch (err) {
          output.error(`vcr: failed to save ${cassette.file}: ${err.message}`)
        }
      }
      forEachHelper(helper => helper._useCassette(null))
      store.vcr = null
    }, true)
  })
}

export function resolveMode(mode, file) {
  if (mode === 'auto') return fs.existsSync(file) ? 'replay' : 'record'
  return mode
}

export function cassettePath(test, options = {}) {
  const dir = path.resolve(store.codeceptDir || process.cwd(), options.dir || defaultConfig.dir)
  const suiteTitle = titleToName(test?.parent?.title) || 'default'
  const testTitle = titleToName(test?.title) || 'test'
  return path.join(dir, suiteTitle, `${testTitle}.har`)
}

function titleToName(title) {
  const name = clearString(title)
  if (name.length <= MAX_NAME_LENGTH) return name
  const hash = createHash('sha256').update(title).digest('hex').slice(0, 8)
  return `${name.slice(0, MAX_NAME_LENGTH - hash.length - 1)}_${hash}`
}

function forEachHelper(fn) {
  const helpers = Container.helpers()
  for (const name of Object.keys(helpers)) {
    if (typeof helpers[name]?._useCassette === 'function') fn(helpers[name])
  }
}
