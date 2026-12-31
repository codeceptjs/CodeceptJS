---
permalink: /moli
title: Testing with Moli
description: Run CodeceptJS tests in Moli, a lightweight headless browser written in Rust, with screenshots and video.
---

# Testing with Moli

[Moli](https://github.com/lexmount/moli) is an open-source **light browser** built in Rust for automation. It runs your app's JavaScript in V8, computes real CSS and lays out and paints pages, so screenshots, failure screenshots and the `screencast` plugin work. In our measurements on a login flow it used about 40% of headless Chromium's memory and 35% less CPU, with a similar total run time.

::: warning Experimental
The `Moli` helper is experimental. Pin the browser version on CI and keep a Playwright or WebDriver job for compatibility-critical tests.
:::

## Setup

Install Moli following the [official instructions](https://github.com/lexmount/moli#direct-installation) and put `moli` on `PATH`. Then add a config that uses it instead of Playwright:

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
    Moli: { url: Playwright.url },
  },
}
```

It runs only the tests tagged `@light`: see [how to choose them](/alternative-browsers#choosing-tests).

If the binary is not on `PATH`, set `binaryPath` in the config or the `MOLI_PATH` environment variable.

If you don't need screenshots, set `layout: false`. Moli then skips layout and painting and uses about 40% less CPU; visibility checks still work on placeholder geometry, but screenshots and the `screencast` plugin do nothing:

```js
Moli: {
  url: 'http://localhost:3000',
  layout: false,
}
```

## Usage

```sh
npx codeceptjs run -c codecept.light.conf.js
```

The helper starts `moli serve` on a free port before the first test and stops it after the last one. Each worker gets its own instance:

```sh
npx codeceptjs run-workers 8 -c codecept.light.conf.js
```

To connect to a Moli you started yourself, set `endpoint`; the helper then never starts or stops it:

```sh
moli serve --layout --realtime --host 127.0.0.1 --port 9222
```

```js
Moli: {
  url: 'http://localhost:3000',
  endpoint: 'http://127.0.0.1:9222',
}
```

## Limitations

- Screenshots are close to Chromium's, but icon fonts that use ligatures (Material Symbols) render as text.
- The screencast records about one frame per second.
- Requires Moli 1.1.30 or newer: the helper starts it with `--layout --realtime`, which keeps layout current. For an older Moli set `realtime: false`; the helper then paints a single pixel before every query (a few milliseconds per step) and the TinyMCE inline editor does not work.
- `clickXY` does not work.
- `attachFile` uploads files without a MIME type; the server receives `application/octet-stream`.
- Links have no default color: `a` computes `color: rgb(0, 0, 0)`.

Like all **agentic browsers**, it does not support iframes, several tabs or popups: see [what to keep on Playwright](/alternative-browsers#choosing-tests).

All options: [Moli helper reference](/helpers/moli).
