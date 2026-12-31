---
permalink: /blood-browser
title: Testing with Blood Browser
description: Run CodeceptJS tests in Blood Browser, a 26 MB headless browser with real rendering, fast screenshots and cheap parallel workers.
---

# Testing with Blood Browser

[Blood Browser](https://github.com/context-dot-dev/blood-browser) is an open-source headless browser written from scratch in the Blood language, distributed as a single 26 MB binary. It has its own layout, painting and JavaScript engine: screenshots, visibility checks, file uploads, clipboard and real mouse input, including `clickXY`, work.

It is the youngest of the [**neo-browsers**](/alternative-browsers) CodeceptJS supports: the first public release is from December 2026.

::: warning Experimental
The `BloodBrowser` helper is experimental. Pin the browser version on CI and keep a Playwright or WebDriver job for compatibility-critical tests.
:::

## Strengths

Measured in [our benchmark](https://github.com/codeceptjs/CodeceptJS/tree/4.x/examples/bench):

- **Fast on small pages.** A suite of short scenarios takes 0.86 s vs 4.62 s with Playwright.
- **Cheap parallel workers.** 160 scenarios on 8 workers take 4.2 s and 223 MB of memory vs 16.4 s and 3.7 GB with Playwright, so a small CI machine can run more workers.
- **Real rendering with almost no cost.** Pages are laid out and painted, and a screenshot takes 2–6 ms vs about 48 ms in Chromium.
- **Real user input.** Clicks are mouse events at real coordinates, so `clickXY` works and a click lands on the element that is actually on top.
- **Broad support of the `I.*` API.** Clipboard, file uploads, nested shadow DOM, `focus` and `blur`, scrolling and ARIA snapshots work. Among the agentic browsers we tested it passes the most tests of the shared helper suite.
- **Easy to install.** One 26 MB binary with no dependencies, under the MIT license.

Choose it for smoke tests, forms, server-rendered pages and other suites with many short scenarios, especially on CI with little memory. Measure it first on a large single-page application, and use Playwright for iframes, several tabs, video or an exact Chromium rendering.

## Setup

Install Blood Browser following the [official instructions](https://github.com/context-dot-dev/blood-browser#quickstart) and put `blood-browser` on `PATH`. Then add a config that uses it instead of Playwright:

```js
// codecept.light.conf.js
import { config as base } from './codecept.conf.js'

const { Playwright, ...otherHelpers } = base.helpers

export const config = {
  ...base,
  grep: '@light',
  output: './output/light',
  helpers: {
    ...otherHelpers,
    BloodBrowser: { url: Playwright.url },
  },
}
```

It runs only the tests tagged `@light`: see [how to choose them](/alternative-browsers#choosing-tests).

If the binary is not on `PATH`, set `binaryPath` in the config or the `BLOOD_BROWSER_PATH` environment variable.

## Usage

```sh
npx codeceptjs run -c codecept.light.conf.js
```

The helper starts `blood-browser serve --cdp` on a free port before the first test and stops it after the last one. Each worker gets its own instance:

```sh
npx codeceptjs run-workers 8 -c codecept.light.conf.js
```

To connect to a Blood Browser you started yourself, set `endpoint`; the helper then never starts or stops it:

```sh
blood-browser serve --cdp --port 9222
```

```js
BloodBrowser: {
  url: 'http://localhost:3000',
  endpoint: 'http://127.0.0.1:9222',
}
```

## Limitations

- JavaScript is interpreted, without a JIT compiler: computation-heavy scripts run about 4 times slower than in Chromium.
- Video is limited: the `screencast` plugin gets about one frame per second and a blank one after each navigation, and the last page can be missing. Use screenshots to inspect failures.
- The rich text editor Trix does not start, and Quill keeps only the first paragraph of a multi-paragraph text.
- Audio and video do not play.
- Its TLS code has not been audited: do not use it with production secrets.
- Linux and macOS on Apple silicon only; on Windows use WSL2.

Like all **agentic browsers**, it does not support iframes, several tabs or popups: see [what to keep on Playwright](/alternative-browsers#choosing-tests).

All options: [BloodBrowser helper reference](/helpers/blood-browser).
