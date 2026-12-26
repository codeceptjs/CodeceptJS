import CDPBrowser from './CDPBrowser.js'

/**
 * ## Configuration
 *
 * This helper should be configured in codecept.conf.js
 *
 * @typedef BloodBrowserConfig
 * @type {object}
 * @prop {string} [endpoint] - connect to a running Blood Browser instead of starting one (ATTACH mode).
 * @prop {string} [binaryPath] - path to the `blood-browser` executable. Checked before `BLOOD_BROWSER_PATH` and `PATH`.
 * @prop {number} [port] - port for `blood-browser serve`. A free port is picked when unset, so parallel workers never collide.
 * @prop {number} [serverStartTimeout=15000] - how long to wait for `blood-browser serve` to start, in milliseconds.
 */
const config = {}

/**
 * BloodBrowser drives [Blood Browser](https://github.com/context-dot-dev/blood-browser), an open-source
 * headless browser written from scratch in the Blood language and controlled over the Chrome DevTools
 * Protocol. It is a single 26 MB binary with its own layout, painting and JavaScript engine: screenshots,
 * visibility checks and real mouse input work.
 *
 * It fits suites with many short scenarios and many parallel workers: it starts in milliseconds and needs
 * a fraction of the memory of Chromium. See [strengths and benchmarks](https://codecept.io/alternative-browsers#blood-browser).
 *
 * The helper starts and stops `blood-browser serve --cdp` for you, the same way Playwright manages its browser.
 *
 * > Blood Browser support is experimental: its first public release is from December 2026. Pin the browser
 * > version in CI and keep a Playwright/WebDriver job for browser-compatibility coverage.
 *
 * ## Modes
 *
 * - **ATTACH** — `endpoint` is set explicitly in the config. The helper only connects to it; it
 *   never spawns or kills anything, no matter what `binaryPath`/`port` are set to.
 * - **SELF-LAUNCH** — `endpoint` is unset and a binary can be resolved, in order: `binaryPath` in
 *   the config, then the `BLOOD_BROWSER_PATH` environment variable, then `blood-browser` on `PATH`.
 *   The helper spawns `blood-browser serve --cdp --host 127.0.0.1 --port <port>` (`port` from the
 *   config, or a free port picked automatically), waits for it to answer, connects, and stops it
 *   when tests finish.
 * - **COURTESY-ATTACH** — `endpoint` is unset and no binary can be resolved, but something already
 *   answers `http://127.0.0.1:9222/json/version` (e.g. `blood-browser serve --cdp` started by hand).
 *   The helper attaches to it and never kills it. If neither a binary nor a running server on :9222
 *   can be found, the helper throws a loud, actionable error.
 *
 * ## Install
 *
 * Follow the [official installation instructions](https://github.com/context-dot-dev/blood-browser#quickstart),
 * then put `blood-browser` on your `PATH`, or point `binaryPath`/`BLOOD_BROWSER_PATH` at it. Builds are
 * available for Linux (x64 and ARM64, glibc 2.28 or newer) and macOS on Apple silicon. CodeceptJS is
 * tested with Blood Browser 0.1.1.
 *
 * ## Limitations
 *
 * - JavaScript is interpreted, without a JIT compiler: computation-heavy scripts run about 4 times slower than in Chromium.
 * - The screencast sends about one frame per second, a blank one after each navigation, and can miss the last page.
 * - No frames or popups.
 * - Audio and video do not play.
 * - The Trix editor does not start, and Quill keeps only the first paragraph of a multi-paragraph text.
 * - Its TLS code has not been audited: do not use it with production secrets.
 *
 * <!-- configuration -->
 *
 * ## Example
 *
 * ```js
 * // inside codecept.conf.js — SELF-LAUNCH mode (recommended): the helper finds/starts/stops
 * // blood-browser on its own, on a free port. Ideal for run-workers: every worker gets its own
 * // instance with no config.
 * {
 *   helpers: {
 *     BloodBrowser: {
 *       url: 'http://localhost',
 *     }
 *   }
 * }
 * ```
 *
 * ```js
 * // ATTACH mode — connect to a Blood Browser instance you manage yourself (remote host, container, etc.)
 * {
 *   helpers: {
 *     BloodBrowser: {
 *       url: 'http://localhost',
 *       endpoint: 'http://127.0.0.1:9222',
 *     }
 *   }
 * }
 * ```
 *
 * ## Methods
 */
class BloodBrowser extends CDPBrowser {
  /**
   * @param {BloodBrowserConfig} config
   */
  constructor(config) {
    super(config)
    this._manageServer(config, {
      name: 'blood-browser',
      envVar: 'BLOOD_BROWSER_PATH',
      args: port => ['serve', '--cdp', '--host', '127.0.0.1', '--port', String(port)],
      releases: 'https://github.com/context-dot-dev/blood-browser/releases',
    })
  }
}

export default BloodBrowser
