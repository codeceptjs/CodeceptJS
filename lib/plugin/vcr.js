import fs from 'fs'
import path from 'path'

import Container from '../container.js'
import event from '../event.js'
import output from '../output.js'
import recorder from '../recorder.js'
import store from '../store.js'
import { clearString } from '../utils.js'
import Cassette from '../helper/network/cassette.js'
import { parsePluginArgs } from '../utils/pluginParser.js'

const defaultConfig = {
  mode: 'auto',
  dir: './cassettes',
}

const MODES = ['auto', 'record', 'replay']

/**
 * Records HTTP traffic of a test into a cassette and replays it on later runs, so tests run
 * against recorded responses instead of a live backend.
 *
 * One cassette per test is stored as a self-contained [HAR 1.2](http://www.softwareishard.com/blog/har-12-spec/)
 * file at `<dir>/<suite title>/<test title>.har` with response bodies embedded. Cassettes are meant to be committed.
 * Only requests whose URL matches `match` go through the cassette; everything else hits the network untouched.
 *
 * Works with these helpers, all sharing the same cassette format and matching rules, so a cassette
 * recorded with one helper replays with another:
 *
 * * **Playwright** — page traffic (`fetch`, XHR, documents, assets) routed via `browserContext.route`.
 *   Node-side `page.request` / `browserContext.request` calls are not covered.
 * * **CDPBrowser** and its subclasses (`Lightpanda`, `Obscura`, `Moli`, `Kitesurf`) — page traffic intercepted with the CDP `Fetch` domain.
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
 * * `match` (required): glob string, RegExp, or an array of them, tested against the full request URL.
 *   Globs follow [minimatch](https://github.com/isaacs/minimatch) rules: `**` matches any number of path segments, `*` matches within one segment.
 * * `mode`: one of
 *   * **auto** — replay when the test's cassette exists, record when it does not (default)
 *   * **record** — always send requests to the network and overwrite the cassette
 *   * **replay** — never send matching requests to the network
 * * `dir`: directory for cassettes, relative to the config file. Default: `./cassettes`.
 *
 * A cassette is saved only when the test passes, so a failed run never leaves a partial cassette behind.
 *
 * #### Generated test data
 *
 * A replay must send the same requests as the recording. Tests that generate random names, emails or ids
 * send different requests on every run and get no match. While a test runs, the plugin publishes its state as
 * `store.vcr`: `{ mode: 'record' | 'replay', file }`, a new object for every cassette, `null` otherwise.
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
 * npx codeceptjs run -p vcr:mode=replay
 * ```
 */
export default function (config = {}) {
  const cliArgs = parsePluginArgs(config._args)
  const options = { ...defaultConfig, ...config, ...cliArgs }

  if (!options.match) {
    output.error('vcr: `match` is required, e.g. match: \'**/api/**\'')
    return
  }
  if (!MODES.includes(options.mode)) {
    output.error(`vcr: unknown mode="${options.mode}". Valid: ${MODES.join(', ')}`)
    return
  }

  const state = { cassette: null, mode: null, passed: false, failed: false }

  event.dispatcher.on(event.test.before, test => {
    const file = cassettePath(test, options)
    const mode = resolveMode(options.mode, file)
    const cassette = mode === 'replay' && fs.existsSync(file) ? Cassette.load(file, { match: options.match }) : new Cassette(file, { match: options.match })
    cassette.hint = 'Re-record with: npx codeceptjs run -p vcr:mode=record'
    state.cassette = cassette
    state.mode = mode
    state.passed = false
    state.failed = false
    store.vcr = { mode, file }
    output.debug(mode === 'record' ? `vcr: recording → ${file}` : `vcr: replaying ← ${file}`)
    forEachHelper(helper => helper._useCassette(cassette, mode))
  })

  event.dispatcher.on(event.test.passed, () => {
    state.passed = true
  })

  event.dispatcher.on(event.test.failed, () => {
    state.failed = true
  })

  event.dispatcher.on(event.test.after, () => {
    const { cassette, mode, passed, failed } = state
    if (!cassette) return
    state.cassette = null
    recorder.add('vcr:eject', () => {
      if (mode === 'record' && passed && !failed) {
        try {
          cassette.save()
          output.debug(`vcr: saved ${cassette.entries.length} entries → ${cassette.file}`)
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
  const suiteTitle = clearString(test?.parent?.title || '').slice(0, 100) || 'default'
  const testTitle = clearString(test?.title || '').slice(0, 100) || 'test'
  return path.join(dir, suiteTitle, `${testTitle}.har`)
}

function forEachHelper(fn) {
  const helpers = Container.helpers()
  for (const name of Object.keys(helpers)) {
    if (typeof helpers[name]?._useCassette === 'function') fn(helpers[name])
  }
}
