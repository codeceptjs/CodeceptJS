---
permalink: /plugins/snapshots
editLink: false
sidebar: auto
title: snapshots
---

## snapshots

Adds visual regression and data snapshot assertions (`I.matchScreenshot`, `I.matchElementScreenshot`, `I.matchSnapshot`) to your tests.

Automatically selects the best backend for the active helper:

* **Playwright** — uses Playwright's native visual snapshot engine (`page._expectScreenshot`, double-`rAF` stability wait, `pixelmatch` / `ssim-cie94`, animation disabling, caret hiding, element masking, CSS `stylePath`, PNG & lossless WebP).
* **Puppeteer, WebDriver, Appium, and CDPBrowser** (`Obscura`, `Lightpanda`, `Moli`, `Kitesurf`, and custom helpers with `saveScreenshot`) — uses CodeceptJS's built-in stability polling loop, temporary CSS/mask prep, and zero-dependency pure-Node PNG perceptual comparator with diff image generation.
* **API / Non-browser suites** (`REST`, `GraphQL`) — `I.matchSnapshot()` compares text, JSON, ARIA, or binary buffers without requiring a browser helper.

Works identically with standard BDD (`Feature` / `Scenario`), Gherkin BDD (`*.feature` including `Scenario Outline`), and parallel `run-workers`.

#### Configuration

```js
plugins: {
  snapshots: {
    enabled: true,
    // Optional defaults:
    // dir: './snapshots',
    // pathTemplate: '{snapshotDir}/{testFileDir}/{testFileName}/{arg}{-projectName}{-platform}{ext}',
    // projectName: 'desktop-chrome',
    // updateSnapshots: 'default', // 'default' | 'all' | 'changed' | 'missing' | 'none'
    // helper: 'Playwright',       // optional explicit helper name when multiple acting helpers exist
    type: 'png',               // 'png' | 'webp' (webp supported on Playwright & Puppeteer)
    animations: 'disabled',    // 'disabled' | 'allow'
    caret: 'hide',             // 'hide' | 'initial'
    scale: 'css',              // 'css' | 'device'
    threshold: 0.2,            // 0..1 perceived color difference per pixel
    maxDiffPixels: 0,          // acceptable differing pixel count
    maxDiffPixelRatio: 0,      // acceptable differing pixel ratio (0..1)
    comparator: 'pixelmatch',  // 'pixelmatch' | 'ssim-cie94' (Playwright)
    stylePath: './screenshot.css', // string | string[] CSS file(s) applied during capture
    mask: ['.live-clock'],     // CodeceptJS or Playwright locators masked on every capture
    maskColor: '#FF00FF',
    fullPage: false,
    omitBackground: false,
    timeout: 5000,
  },
}
```

#### Methods

* `I.matchScreenshot(nameOrOptions?, options?)` — captures a stable page screenshot and compares it against its baseline.
* `I.matchElementScreenshot(locator, nameOrOptions?, options?)` — captures and compares a specific element (respects `within()` and `switchTo()`).
* `I.matchSnapshot(actual, nameOrOptions?, options?)` — compares a string or `Buffer` (text, JSON, ARIA snapshot, binary) against its baseline.

```js
Feature('Homepage')

Scenario('matches visual and text baselines', async ({ I }) => {
  I.amOnPage('/')
  I.matchScreenshot()
  I.matchScreenshot('landing.png', { fullPage: true, maxDiffPixels: 100, mask: ['.timestamp'] })
  I.matchElementScreenshot('.hero', 'hero.png', { threshold: 0.1 })

  const heading = await I.grabTextFrom('.hero__title')
  I.matchSnapshot(heading, 'hero-title.txt')
})
```

#### CLI Examples

Update baselines or enable the plugin on the fly via `-p snapshots`:

```sh
# Enable without editing codecept.conf.js
npx codeceptjs run -p snapshots

# Generate or overwrite all baselines
npx codeceptjs run -p snapshots:update
npx codeceptjs run -p snapshots:update=all

# Granular update modes
npx codeceptjs run -p snapshots:update=changed
npx codeceptjs run -p snapshots:update=missing
npx codeceptjs run -p snapshots:update=none

# Works with Gherkin features and parallel workers
npx codeceptjs run --features -p snapshots:update
npx codeceptjs run-workers 4 -p snapshots:update

# Inline option overrides
npx codeceptjs run -p snapshots:threshold=0.1:maxDiffPixels=50
```

#### Update Modes & CI Behavior

Precedence: per-call `updateSnapshots` option → CLI `-p snapshots:update[=mode]` → `CODECEPT_UPDATE_SNAPSHOTS` env var → `plugins.snapshots.updateSnapshots` config → default (`none` when `CI` is set, `default` locally).

| Mode | Behavior |
| :--- | :--- |
| `default` | Local default. Writes missing baselines and fails the run once so you can review and commit them; fails on visual diffs. |
| `none` | CI default (when `CI` is set). Never writes baselines; fails on missing baselines or diffs. |
| `missing` | Writes missing baselines and passes; fails on diffs against existing baselines. |
| `changed` | Writes missing baselines and updates baselines that exceed diff tolerance, passing. |
| `all` | Writes missing baselines and updates every baseline whose bytes differ, passing. |

#### Baseline Paths & Failure Artifacts

By default, baselines are colocated next to each test or `.feature` file in `<testFile>-snapshots/<name>-<browser>-<platform>.<ext>`. For Gherkin `Scenario Outline`, each `Examples` row automatically includes `-example-1`, `-example-2`, etc.

Supported `pathTemplate` placeholders: `{snapshotDir}`, `{testDir}`, `{testFileDir}`, `{testFileName}`, `{testFilePath}`, `{testName}`, `{arg}`, `{projectName}`, `{-projectName}`, `{platform}`, `{-platform}`, `{snapshotSuffix}`, `{-snapshotSuffix}`, `{ext}`.

On mismatch, diagnostic files (`*-expected.<ext>`, `*-actual.<ext>`, `*-diff.<ext>`, and `*-previous.<ext>` when unstable) are written under `<output>/snapshots/<testFile>/` and attached to `test.artifacts`.
