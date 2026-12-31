---
permalink: /kitesurf
title: Testing with Kitesurf
description: Run CodeceptJS tests in Kitesurf, the open-source browser engine by Cloudflare, on your machine or in the cloud.
---

# Testing with Kitesurf

[Kitesurf](https://github.com/cloudflare/kitesurf) is Cloudflare's open-source **agentic browser** built on Cloudflare Workers, with real layout and rendering: screenshots and the `screencast` plugin work. Run it locally for development and CI, or use it in the cloud through Cloudflare Browser Run, where sessions start in about a second and the number of parallel browsers is limited only by how far your suite splits.

Page JavaScript runs in Boa, a JavaScript engine written in Rust. Some libraries that work in V8 fail to start in it.

Kitesurf starts a fresh isolated worker for every page, so each navigation costs about 200 ms on a local engine. A suite runs about 4 times slower than on [Lightpanda](/lightpanda), [Moli](/moli) or [Obscura](/obscura), close to Playwright.

::: warning Experimental
The `Kitesurf` helper is experimental. Keep a Playwright or WebDriver job for compatibility-critical tests.
:::

## Local engine

Build and start the engine following the [Kitesurf README](https://github.com/cloudflare/kitesurf#run-locally). It listens on `http://127.0.0.1:8787`. Point the helper at it with `endpoint`; the helper connects but never starts or stops the engine:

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
    Kitesurf: {
      url: Playwright.url,
      endpoint: 'http://127.0.0.1:8787',
    },
  },
}
```

This config runs only the tests tagged `@light`: see [how to choose them](/alternative-browsers#choosing-tests).

```sh
npx codeceptjs run -c codecept.light.conf.js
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

## Cloudflare Browser Run

Without `endpoint`, the helper opens a Kitesurf session in Cloudflare Browser Run, currently a free beta. A cloud browser cannot reach `localhost`: test a deployed environment or expose your app with a tunnel such as `cloudflared tunnel --url http://localhost:3000`.

Enable [Cloudflare Browser Run](https://developers.cloudflare.com/browser-run/) and create an API token with the **Browser Rendering → Edit** permission. Export the credentials:

```sh
export CF_ACCOUNT_ID=your-account-id
export CF_API_TOKEN=your-api-token
```

Then use the same config without `endpoint`:

```js
Kitesurf: {
  url: 'https://staging.myapp.com',
}
```

Every worker opens its own cloud session:

```sh
npx codeceptjs run-workers 16 -c codecept.light.conf.js
```

## Limitations

- `attachFile` does not upload files.
- Clipboard actions do not work: pages are never a secure context, even on `localhost`.
- A click can hit the wrong element when a child overflows a container with `overflow: hidden`.
- Rich text editors Quill, Trix and ACE do not work; TinyMCE does not start on a pre-filled element.
- A Base UI radio group does not uncheck the previously selected radio.
- Links compute `cursor: auto` instead of `pointer`.

Like all **light browsers**, it does not support iframes, several tabs or popups: see [what to keep on Playwright](/alternative-browsers#choosing-tests).

All options: [Kitesurf helper reference](/helpers/kitesurf).
