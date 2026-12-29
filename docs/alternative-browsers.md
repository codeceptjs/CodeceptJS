---
permalink: /alternative-browsers
title: Alternative Browser Engines
---

# Alternative Browser Engines

::: warning Experimental
The `Obscura`, `Lightpanda`, `Moli`, `BloodBrowser` and `Kitesurf` helpers are experimental. Keep a Playwright or WebDriver job for compatibility-critical tests.
:::

Playwright drives full Chromium, Firefox and WebKit: the most accurate way to test what users see, at the cost of a heavy browser per worker. Alternative engines trade part of that accuracy for speed, a small footprint, or cloud scale. Obscura, Lightpanda, Moli, Blood Browser and Kitesurf are open source and run on your machine; Kitesurf also runs in Cloudflare's cloud. They are a good fit for functional tests (text appears, form submits, redirect happens, cookie is set) and a poor one for anything visual.

| Engine | Screenshots | Video (`screencast` plugin) |
| --- | --- | --- |
| Obscura | yes | yes |
| Lightpanda | text layout only | no |
| Moli | yes | yes |
| Blood Browser | yes | limited |
| Kitesurf | yes | yes |

Your tests do not change. `I.amOnPage`, `I.click`, `I.fillField`, `I.see`, `I.seeElement` and the rest of the `I.*` web API work the same; you only swap the helper in the config. All engines below speak Chrome DevTools Protocol, so there is no `npx playwright install` step.

Compared to Playwright, none of them supports iframes (`switchTo`), multiple tabs, popups, `dragAndDrop`, `moveCursorTo`, or Playwright-only APIs such as `usePlaywrightTo` and `mockRoute`. Tag scenarios that need those and skip them on the alternative engine:

```sh
npx codeceptjs run --grep @playwright-only --invert
```

To see which `I.*` actions the configured engine supports:

```sh
npx codeceptjs list
```

### Cookies Between Tests

Obscura, Lightpanda, Moli, BloodBrowser and Kitesurf helpers clean cookies after each test, as well as localStorage and sessionStorage of the last opened page. Two options change that:

- `keepCookies: true` keeps cookies and still cleans storage.
- `keepBrowserState: true` keeps cookies and doesn't clean storage.

```js
Lightpanda: {
  url: 'http://localhost:3000',
  keepCookies: true,
}
```

If several workers connect to one browser through `endpoint`, they share its cookies, and a test that ends in one worker logs out the others. Let the helper start a browser per worker, or set `keepCookies: true`.

## Obscura

[Obscura](https://github.com/h4ckf0r0day/obscura) is a lightweight open-source browser with a real V8 engine and its own rendering engine, distributed as a single binary for Linux, macOS and Windows. Unlike Lightpanda it renders: layout, visibility checks, screenshots and the `screencast` plugin work.

Limitations:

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

### Setup

Install Obscura following the [official instructions](https://github.com/h4ckf0r0day/obscura#installation) and put `obscura` on `PATH`. Then enable the helper:

```js
// codecept.conf.js
export const config = {
  helpers: {
    Obscura: {
      url: 'http://localhost:3000',
    },
  },
}
```

If the binary is not on `PATH`, set `binaryPath` in the config or the `OBSCURA_PATH` environment variable.

### Usage

```sh
npx codeceptjs run
```

The helper starts `obscura serve` on a free port before the first test and stops it after the last one, like Playwright manages Chromium. Each worker gets its own instance:

```sh
npx codeceptjs run-workers 8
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

All options: [Obscura helper reference](/helpers/obscura).

## Lightpanda

[Lightpanda](https://lightpanda.io) is an open-source headless browser built from scratch for automation. It runs your app's JavaScript in V8 but never paints anything, which makes it start in milliseconds and use a fraction of Chromium's memory. It computes enough layout for `seeElement`, `waitForVisible` and other visibility checks.

Limitations:

- Screenshots show the text layout Lightpanda computes, not what a browser paints: no images, web fonts, backgrounds or CSS colours. Good enough to see what was on the page when a test failed.
- No video: the `screencast` plugin records nothing.
- No scrolling: `scrollTo` and `scrollPageToBottom` have no effect.
- `clickXY` does not work.
- Clipboard actions do not work.
- Computed styles cover `display`, `visibility` and `opacity`; other CSS properties are unreliable.
- Rich text editors TinyMCE, Trix and Monaco do not work.
- Linux and macOS only; on Windows use WSL2.
- Licensed under AGPL-3.0. It runs as a separate process, so it does not affect the license of your tests.

### Setup

Install Lightpanda following the [official instructions](https://lightpanda.io/docs/open-source/installation) and put `lightpanda` on `PATH`. Then enable the helper:

```js
// codecept.conf.js
export const config = {
  helpers: {
    Lightpanda: {
      url: 'http://localhost:3000',
    },
  },
}
```

If the binary is not on `PATH`, set `binaryPath` in the config or the `LIGHTPANDA_PATH` environment variable.

### Usage

```sh
npx codeceptjs run
```

The helper starts `lightpanda serve` on a free port with telemetry turned off, and stops it after the last test. Each worker gets its own instance:

```sh
npx codeceptjs run-workers 8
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

All options: [Lightpanda helper reference](/helpers/lightpanda).

## Moli

[Moli](https://github.com/lexmount/moli) is an open-source headless browser built in Rust for automation. It runs your app's JavaScript in V8, computes real CSS and lays out and paints pages, so screenshots, failure screenshots and the `screencast` plugin work. In our measurements on a login flow it used about 40% of headless Chromium's memory and 35% less CPU, with a similar total run time.

Limitations:

- Screenshots are close to Chromium's, but icon fonts that use ligatures (Material Symbols) render as text.
- The screencast records about one frame per second.
- Requires Moli 1.1.30 or newer: the helper starts it with `--layout --realtime`, which keeps layout current. For an older Moli set `realtime: false`; the helper then paints a single pixel before every query (a few milliseconds per step) and the TinyMCE inline editor does not work.
- `clickXY` does not work.
- `attachFile` uploads files without a MIME type; the server receives `application/octet-stream`.
- Links have no default color: `a` computes `color: rgb(0, 0, 0)`.

### Setup

Install Moli following the [official instructions](https://github.com/lexmount/moli#direct-installation) and put `moli` on `PATH`. Then enable the helper:

```js
// codecept.conf.js
export const config = {
  helpers: {
    Moli: {
      url: 'http://localhost:3000',
    },
  },
}
```

If the binary is not on `PATH`, set `binaryPath` in the config or the `MOLI_PATH` environment variable.

If you don't need screenshots, set `layout: false`. Moli then skips layout and painting and uses about 40% less CPU; visibility checks still work on placeholder geometry, but screenshots and the `screencast` plugin do nothing:

```js
Moli: {
  url: 'http://localhost:3000',
  layout: false,
}
```

### Usage

```sh
npx codeceptjs run
```

The helper starts `moli serve` on a free port before the first test and stops it after the last one. Each worker gets its own instance:

```sh
npx codeceptjs run-workers 8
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

All options: [Moli helper reference](/helpers/moli).

## Blood Browser

[Blood Browser](https://github.com/context-dot-dev/blood-browser) is an open-source headless browser written from scratch in the Blood language, distributed as a single 26 MB binary. It has its own layout, painting and JavaScript engine: screenshots, visibility checks, file uploads, clipboard and real mouse input, including `clickXY`, work.

It is the youngest engine here: the first public release is from December 2026.

Strengths, measured with version 0.1.1 in [our benchmark](https://github.com/codeceptjs/CodeceptJS/tree/4.x/examples/bench):

- **Fast on small pages.** A suite of short scenarios takes 0.86 s, against 4.62 s with Playwright.
- **Cheap parallel workers.** 160 scenarios on 8 workers take 4.2 s and 223 MB of memory, against 16.4 s and 3.7 GB with Playwright, so a small CI machine can run more workers.
- **Real rendering with almost no cost.** Pages are laid out and painted, and a screenshot takes 2–6 ms, against about 48 ms in Chromium.
- **Real user input.** Clicks are mouse events at real coordinates, so `clickXY` works and a click lands on the element that is actually on top.
- **Broad support of the `I.*` API.** Clipboard, file uploads, nested shadow DOM, `focus` and `blur`, scrolling and ARIA snapshots work. Among the alternative engines we tested it passes the most tests of the shared helper suite.
- **Easy to install.** One 26 MB binary with no dependencies, under the MIT license.

Choose it for smoke tests, forms, server-rendered pages and other suites with many short scenarios, especially on CI with little memory. Measure it first on a large single-page application, and use Playwright for iframes, several tabs, video or an exact Chromium rendering.

Limitations:

- JavaScript is interpreted, without a JIT compiler: computation-heavy scripts run about 4 times slower than in Chromium.- Video is limited: the `screencast` plugin gets about one frame per second and a blank one after each navigation, and the last page can be missing. Use screenshots to inspect failures.
- The rich text editor Trix does not start, and Quill keeps only the first paragraph of a multi-paragraph text.
- Audio and video do not play.
- Its TLS code has not been audited: do not use it with production secrets.
- Linux and macOS on Apple silicon only; on Windows use WSL2.

### Setup

Install Blood Browser following the [official instructions](https://github.com/context-dot-dev/blood-browser#quickstart) and put `blood-browser` on `PATH`. Then enable the helper:

```js
// codecept.conf.js
export const config = {
  helpers: {
    BloodBrowser: {
      url: 'http://localhost:3000',
    },
  },
}
```

If the binary is not on `PATH`, set `binaryPath` in the config or the `BLOOD_BROWSER_PATH` environment variable.

### Usage

```sh
npx codeceptjs run
```

The helper starts `blood-browser serve --cdp` on a free port before the first test and stops it after the last one. Each worker gets its own instance:

```sh
npx codeceptjs run-workers 8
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

All options: [BloodBrowser helper reference](/helpers/blood-browser).

## Kitesurf

[Kitesurf](https://github.com/cloudflare/kitesurf) is Cloudflare's open-source browser engine built on Cloudflare Workers, with real layout and rendering: screenshots and the `screencast` plugin work. Run it locally for development and CI, or use it in the cloud through Cloudflare Browser Run, where sessions start in about a second and the number of parallel browsers is limited only by how far your suite splits.

Page JavaScript runs in Boa, a JavaScript engine written in Rust, not V8, so some libraries fail to start.

Kitesurf starts a fresh isolated worker for every page, so each navigation costs about 200 ms on a local engine. A suite runs about 4 times slower than on Lightpanda, Moli or Obscura, close to Playwright. In exchange, it is the only engine here with real layout and screenshots.

Limitations:

- `attachFile` does not upload files.
- Clipboard actions do not work: pages are never a secure context, even on `localhost`.
- A click can hit the wrong element when a child overflows a container with `overflow: hidden`.
- Rich text editors Quill, Trix and ACE do not work; TinyMCE does not start on a pre-filled element.
- A Base UI radio group does not uncheck the previously selected radio.
- Links compute `cursor: auto` instead of `pointer`.

### Local engine

Build and start the engine following the [Kitesurf README](https://github.com/cloudflare/kitesurf#run-locally). It listens on `http://127.0.0.1:8787`. Point the helper at it with `endpoint`; the helper connects but never starts or stops the engine:

```js
// codecept.conf.js
export const config = {
  helpers: {
    Kitesurf: {
      url: 'http://localhost:3000',
      endpoint: 'http://127.0.0.1:8787',
    },
  },
}
```

The same `endpoint` works for an engine you deploy to your own Cloudflare account. If it sits behind Cloudflare Access, pass the service token in `headers`:

```js
Kitesurf: {
  url: 'https://staging.myapp.com',
  endpoint: 'https://kitesurf.example.com',
  headers: {
    'CF-Access-Client-Id': process.env.CF_ACCESS_CLIENT_ID,
    'CF-Access-Client-Secret': process.env.CF_ACCESS_CLIENT_SECRET,
  },
}
```

### Cloudflare Browser Run

Without `endpoint`, the helper opens a Kitesurf session in Cloudflare Browser Run, currently a free beta. A cloud browser cannot reach `localhost`: test a deployed environment or expose your app with a tunnel such as `cloudflared tunnel --url http://localhost:3000`.

Enable [Cloudflare Browser Run](https://developers.cloudflare.com/browser-run/) and create an API token with the **Browser Rendering → Edit** permission. Export the credentials:

```sh
export CF_ACCOUNT_ID=your-account-id
export CF_API_TOKEN=your-api-token
```

Then enable the helper:

```js
// codecept.conf.js
export const config = {
  helpers: {
    Kitesurf: {
      url: 'https://staging.myapp.com',
    },
  },
}
```

Every worker opens its own cloud session:

```sh
npx codeceptjs run-workers 16
```

All options: [Kitesurf helper reference](/helpers/kitesurf).
