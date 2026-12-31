---
permalink: /lightpanda
title: Testing with Lightpanda
description: Run CodeceptJS tests in Lightpanda, a fast headless browser for AI agents and automation that uses a fraction of the memory of Chromium.
---

# Testing with Lightpanda

[Lightpanda](https://lightpanda.io) is an open-source **headless browser for AI agents** and automation, built from scratch. It runs your app's JavaScript in V8 but never paints anything, which makes it start in milliseconds and use a fraction of Chromium's memory. It computes enough layout for `seeElement`, `waitForVisible` and other visibility checks.

::: warning Experimental
The `Lightpanda` helper is experimental. Pin the browser version on CI and keep a Playwright or WebDriver job for compatibility-critical tests.
:::

## Setup

Install Lightpanda following the [official instructions](https://lightpanda.io/docs/open-source/installation) and put `lightpanda` on `PATH`. Then add a config that uses it instead of Playwright:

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
    Lightpanda: { url: Playwright.url },
  },
}
```

It runs only the tests tagged `@light`: see [how to choose them](/alternative-browsers#choosing-tests).

If the binary is not on `PATH`, set `binaryPath` in the config or the `LIGHTPANDA_PATH` environment variable.

## Usage

```sh
npx codeceptjs run -c codecept.light.conf.js
```

The helper starts `lightpanda serve` on a free port with telemetry turned off, and stops it after the last test. Each worker gets its own instance:

```sh
npx codeceptjs run-workers 8 -c codecept.light.conf.js
```

To connect to a Lightpanda you started yourself, set `endpoint`; the helper then never starts or stops it:

```sh
LIGHTPANDA_DISABLE_TELEMETRY=true lightpanda serve --host 127.0.0.1 --port 9222
```

```js
Lightpanda: {
  url: 'http://localhost:3000',
  endpoint: 'http://127.0.0.1:9222',
}
```

## Limitations

- Screenshots show only the text layout, without images, web fonts, backgrounds or CSS colours. You can still see what was on the page when a test failed.
- No video: the `screencast` plugin records nothing.
- No scrolling: `scrollTo` and `scrollPageToBottom` have no effect.
- `clickXY` does not work.
- Clipboard actions do not work.
- Computed styles cover `display`, `visibility` and `opacity`; other CSS properties are unreliable.
- Rich text editors TinyMCE, Trix and Monaco do not work.
- Linux and macOS only; on Windows use WSL2.
- Licensed under AGPL-3.0. It runs as a separate process, so it does not affect the license of your tests.

Like all **agentic browsers**, it does not support iframes, several tabs or popups: see [what to keep on Playwright](/alternative-browsers#choosing-tests).

All options: [Lightpanda helper reference](/helpers/lightpanda).
