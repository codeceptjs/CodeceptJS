import Helper from '@codeceptjs/helper'
import Container from '../container.js'
import event from '../event.js'
import store from '../store.js'
import { parsePluginArgs } from '../utils/pluginParser.js'
import { createSnapshotTracker, matchDataSnapshot, matchVisualSnapshot, resolveActingHelper } from '../snapshot/index.js'

const defaultConfig = {
  type: 'png',
  animations: 'disabled',
  caret: 'hide',
  scale: 'css',
  threshold: 0.2,
  fullPage: false,
  omitBackground: false,
}

class SnapshotsHelper extends Helper {
  constructor(config = {}, cliUpdateSnapshots = undefined) {
    super(config)
    this._snapshotConfig = config
    this._cliUpdateSnapshots = cliUpdateSnapshots
    this._tracker = createSnapshotTracker()
    this.currentRunningTest = null
  }

  _before(test) {
    this.currentRunningTest = test
    this._tracker.reset()
  }

  _getTargetHelper(overrideHelperName) {
    const helperName = overrideHelperName || this._snapshotConfig.helper
    return resolveActingHelper(Container.helpers(), helperName)
  }

  /**
   * Captures a stable screenshot of the current page and compares it against a baseline image.
   * Uses Playwright's native visual snapshot engine when Playwright is active, or the built-in
   * stability and PNG comparison engine for Puppeteer, WebDriver, Appium, and CDPBrowser helpers.
   *
   * ```js
   * I.matchScreenshot();
   * I.matchScreenshot('landing.png');
   * I.matchScreenshot('landing.webp', { fullPage: true, maxDiffPixels: 100, mask: ['.timestamp'] });
   * I.matchScreenshot({ threshold: 0.1, stylePath: './screenshot.css' });
   * ```
   *
   * @param {string | string[] | object} [nameOrOptions] snapshot filename (`.png` or `.webp`), path segments, or options object
   * @param {object} [options] visual comparison options (`fullPage`, `clip`, `mask`, `maskColor`, `animations`, `caret`, `scale`, `omitBackground`, `stylePath`, `threshold`, `maxDiffPixels`, `maxDiffPixelRatio`, `comparator`, `timeout`, `type`, `updateSnapshots`, `helper`)
   */
  async matchScreenshot(nameOrOptions = {}, options = {}) {
    const helperOverride = typeof nameOrOptions === 'object' && !Array.isArray(nameOrOptions) ? nameOrOptions.helper : options.helper
    const helper = this._getTargetHelper(helperOverride)
    await matchVisualSnapshot({
      helper,
      nameOrOptions,
      optOptions: options,
      test: this.currentRunningTest || store.currentTest,
      snapshotConfig: this._snapshotConfig,
      cliUpdateSnapshots: this._cliUpdateSnapshots,
      tracker: this._tracker,
    })
  }

  /**
   * Captures a stable screenshot of a specific element and compares it against a baseline image.
   *
   * ```js
   * I.matchElementScreenshot('.hero');
   * I.matchElementScreenshot('#checkout-card', 'checkout-card.png', { maxDiffPixels: 20 });
   * I.matchElementScreenshot({ role: 'dialog' }, 'modal.png', { mask: ['.timestamp'] });
   * ```
   *
   * @param {CodeceptJS.LocatorOrString | any} locator element located by CSS|XPath|strict locator or Playwright Locator
   * @param {string | string[] | object} [nameOrOptions] snapshot filename (`.png` or `.webp`), path segments, or options object
   * @param {object} [options] visual comparison options
   */
  async matchElementScreenshot(locator, nameOrOptions = {}, options = {}) {
    const helperOverride = typeof nameOrOptions === 'object' && !Array.isArray(nameOrOptions) ? nameOrOptions.helper : options.helper
    const helper = this._getTargetHelper(helperOverride)
    await matchVisualSnapshot({
      helper,
      locator,
      nameOrOptions,
      optOptions: options,
      test: this.currentRunningTest || store.currentTest,
      snapshotConfig: this._snapshotConfig,
      cliUpdateSnapshots: this._cliUpdateSnapshots,
      tracker: this._tracker,
    })
  }

  /**
   * Compares arbitrary text or binary data against a baseline snapshot file.
   * Works with any helper (or without a browser helper, e.g. for REST/GraphQL/ARIA snapshots).
   *
   * ```js
   * const heading = await I.grabTextFrom('.hero__title');
   * I.matchSnapshot(heading, 'hero.txt');
   * const aria = await I.grabAriaSnapshot();
   * I.matchSnapshot(aria, 'page-aria.yml');
   * ```
   *
   * @param {string | Buffer} actual string or Buffer value to compare
   * @param {string | string[] | object} [nameOrOptions] snapshot filename, path segments, or options object
   * @param {object} [options] snapshot comparison options (`threshold`, `maxDiffPixels`, `maxDiffPixelRatio`, `comparator`, `updateSnapshots`)
   */
  async matchSnapshot(actual, nameOrOptions = {}, options = {}) {
    const helperOverride = typeof nameOrOptions === 'object' && !Array.isArray(nameOrOptions) ? nameOrOptions.helper : options.helper
    const helper = this._getTargetHelper(helperOverride)
    await matchDataSnapshot({
      actual,
      helper,
      nameOrOptions,
      optOptions: options,
      test: this.currentRunningTest || store.currentTest,
      snapshotConfig: this._snapshotConfig,
      cliUpdateSnapshots: this._cliUpdateSnapshots,
      tracker: this._tracker,
    })
  }
}

/**
 * Adds visual regression and data snapshot assertions (`I.matchScreenshot`, `I.matchElementScreenshot`,
 * `I.matchSnapshot`) across browser helpers, using Playwright's native visual snapshot engine when
 * Playwright is active and a built-in zero-dependency stability + PNG pixelmatch comparator for
 * Puppeteer, WebDriver, Appium, and CDPBrowser (`Obscura`, `Lightpanda`, `Moli`, `Kitesurf`).
 *
 * Works identically with standard BDD (`Feature` / `Scenario`), Gherkin BDD (`*.feature` including
 * `Scenario Outline`), and parallel `run-workers`.
 *
 * #### Configuration
 *
 * ```js
 * plugins: {
 *   snapshots: {
 *     enabled: true,
 *     // Optional defaults:
 *     // dir: './snapshots',
 *     // pathTemplate: '{snapshotDir}/{testFileDir}/{testFileName}/{arg}{-projectName}{-platform}{ext}',
 *     // projectName: 'desktop-chrome',
 *     // updateSnapshots: 'default', // 'default' | 'all' | 'changed' | 'missing' | 'none'
 *     threshold: 0.2,
 *     maxDiffPixels: 0,
 *     animations: 'disabled',
 *     stylePath: './screenshot.css',
 *   },
 * }
 * ```
 *
 * #### Updating baselines from CLI
 *
 * ```sh
 * npx codeceptjs run -p snapshots:update
 * npx codeceptjs run -p snapshots:update=changed
 * npx codeceptjs run --features -p snapshots:update
 * npx codeceptjs run-workers 4 -p snapshots:update
 * ```
 */
const NUMERIC_CLI_OPTIONS = ['threshold', 'maxDiffPixels', 'maxDiffPixelRatio', 'timeout']

function coerceCliOptions(cliArgs) {
  const out = { ...cliArgs }
  for (const key of NUMERIC_CLI_OPTIONS) {
    if (typeof out[key] === 'string' && out[key].trim() !== '') {
      const num = Number(out[key])
      if (Number.isFinite(num)) out[key] = num
    }
  }
  return out
}

export default function snapshotsPlugin(config = {}) {
  const cliArgs = coerceCliOptions(parsePluginArgs(config._args))
  const { update: cliUpdate, updateSnapshots: cliUpdateSnapshotsArg, ...restCliArgs } = cliArgs
  const cliUpdateSnapshots = cliUpdate !== undefined ? cliUpdate : cliUpdateSnapshotsArg

  const { _args, ...restConfig } = config
  const resolvedConfig = {
    ...defaultConfig,
    ...restConfig,
    ...restCliArgs,
  }

  const helperInstance = new SnapshotsHelper(resolvedConfig, cliUpdateSnapshots)

  // Register on Container.helpers() before actor creation so I.matchScreenshot /
  // I.matchElementScreenshot / I.matchSnapshot are automatically bound onto I.
  const helpers = Container.helpers()
  if (helpers) {
    helpers.Snapshots = helperInstance
  }

  event.dispatcher.on(event.test.before, test => {
    if (Container.helpers()?.Snapshots === helperInstance) {
      helperInstance._before(test)
    }
  })

  return helperInstance
}

export { SnapshotsHelper }
