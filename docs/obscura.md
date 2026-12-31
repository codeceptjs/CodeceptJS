---
permalink: /obscura
title: Testing with Obscura
description: Run CodeceptJS tests in Obscura, a lightweight open-source headless browser with its own rendering engine, screenshots and video.
---

# Testing with Obscura

[Obscura](https://github.com/h4ckf0r0day/obscura) is a **lightweight headless browser** with a real V8 engine and its own rendering engine, open source and distributed as a single binary for Linux, macOS and Windows. Unlike [Lightpanda](/lightpanda) it renders: layout, visibility checks, screenshots and the `screencast` plugin work.

::: warning Experimental
The `Obscura` helper is experimental. Pin the browser version on CI and keep a Playwright or WebDriver job for compatibility-critical tests.
:::

## Setup

Install Obscura following the [official instructions](https://github.com/h4ckf0r0day/obscura#installation) and put `obscura` on `PATH`. Then add a config that uses it instead of Playwright:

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
    Obscura: { url: Playwright.url },
  },
}
```

It runs only the tests tagged `@light`: see [how to choose them](/alternative-browsers#choosing-tests).

If the binary is not on `PATH`, set `binaryPath` in the config or the `OBSCURA_PATH` environment variable.

## Usage

```sh
npx codeceptjs run -c codecept.light.conf.js
```

The helper starts `obscura serve` on a free port before the first test and stops it after the last one, like Playwright manages Chromium. Each worker gets its own instance:

```sh
npx codeceptjs run-workers 8 -c codecept.light.conf.js
```

To connect to an Obscura you started yourself, set `endpoint`; the helper then never starts or stops it:

```sh
obscura serve --port 9222 --allow-private-network --allow-file-access
```

```js
Obscura: {
  url: 'http://localhost:3000',
  endpoint: 'http://127.0.0.1:9222',
}
```

## Limitations

- `attachFile` does not upload files.
- `Secure` cookies are stored but not sent to `http://localhost`: a login that sets a `Secure` session cookie does not stick on a local HTTP server.
- Clicks inside nested shadow DOM do not work.
- [BrowserRequest](/helpers/browser-request) can't mock requests. A request is reported only when its response is received, and without its headers and body.
- `focus` and `blur` have no effect.
- Clipboard actions do not work.
- A `<select multiple>` submits only its first selected option.
- An element inside a `visibility: hidden` parent is reported as visible.
- Some computed styles (`cursor`, `user-select`) differ from Chromium.
- Rich text editors TinyMCE, Trix, Monaco and ProseMirror do not work.

Like all **agentic browsers**, it does not support iframes, several tabs or popups: see [what to keep on Playwright](/alternative-browsers#choosing-tests).

All options: [Obscura helper reference](/helpers/obscura).
