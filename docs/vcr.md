---
permalink: /vcr
title: Record and Replay HTTP (VCR)
---

# Record and Replay HTTP (VCR)

The `vcr` plugin records the HTTP responses a test receives and replays them on later runs. Tests stop depending on a live backend: they get the same data every time, run faster, and keep working when the API is down or slow.

A recording is called a cassette. Each test gets its own cassette, stored as a [HAR](http://www.softwareishard.com/blog/har-12-spec/) file you commit next to your tests.

## Quick Start

Enable the plugin and say which requests to record:

```js
// codecept.conf.js
plugins: {
  vcr: {
    enabled: true,
    match: '**/api/**',
  },
}
```

Run the tests as usual:

```
npx codeceptjs run
```

The first run talks to the real backend and writes a cassette for every test that passes. Every later run replays from those cassettes and sends no matching request to the network.

No change to the tests is needed, and nothing in the config names a helper: the plugin attaches to every enabled helper that supports it.

## Supported Helpers

| Helper | What is recorded |
| --- | --- |
| Playwright | requests made by the page: `fetch`, XHR, documents, assets |
| Lightpanda, Obscura, Moli, Kitesurf, CDPBrowser | requests made by the page |
| REST, GraphQL | requests sent with `I.sendGetRequest`, `I.sendPostRequest`, `I.sendQuery` and the rest |

All of them read and write the same cassette. A cassette recorded in Playwright replays in Lightpanda, and a request recorded from the page can be replayed for a REST call to the same endpoint.

Not covered: Puppeteer, WebDriver and Appium; Playwright's `I.makeApiRequest` (it runs outside the page, so page routing does not see it); WebSockets and streaming responses.

> Recording and replay were verified on Playwright, Lightpanda and REST, including cassettes recorded in Playwright and replayed in Lightpanda. Obscura, Moli and Kitesurf share the Lightpanda code path but were not run.

## Modes

| mode | behaviour |
| --- | --- |
| `auto` (default) | replay when the test has a cassette, record when it does not |
| `record` | always call the backend and overwrite the cassette |
| `replay` | never call the backend for matching requests |

Set it in the config with `mode`, or for one run from the command line:

```
npx codeceptjs run -p vcr:mode=record
npx codeceptjs run -p vcr:mode=replay
npx codeceptjs run --grep "checkout" -p vcr:mode=record
```

Use `replay` on CI. In `auto`, a test added without a cassette would quietly record against whatever backend CI can reach.

## Choosing What to Record

`match` takes a glob, a RegExp, or an array of them. It is tested against the full request URL. In a glob, `**` matches anything and `*` matches anything except `/`.

```js
match: '**/api/**'
match: /\/graphql$/
match: ['**/api/**', 'https://payments.example.com/**']
```

Requests that do not match are left alone and go to the network. Keep `match` to your API endpoints: recording HTML and assets makes cassettes large and ties them to one build of the frontend.

To skip images, fonts and stylesheets altogether, use the helper's own `blockResources` option. It works together with `vcr`.

## Cassettes

A cassette is saved to `<dir>/<suite title>/<test title>.har`. `dir` defaults to `./cassettes`, relative to the config file:

```js
vcr: {
  enabled: true,
  match: '**/api/**',
  dir: './tests/cassettes',
}
```

- The file name comes from the suite and test titles. Renaming a test orphans its cassette; rename the file too, or re-record.
- A cassette is written only when the test passes, so a failed recording run leaves nothing behind.
- Response bodies are stored inside the file. It opens in the Network tab of browser devtools and can be edited by hand.

::: warning
Cassettes contain request headers and response bodies exactly as sent, including `Authorization` headers, cookies and tokens. Record against a test account and review cassettes before committing them.
:::

## How Requests Are Matched

On replay, a request is answered with the recorded response that has the same:

- method
- path and query string (the order of query parameters does not matter)
- request body, when the recorded request had one

The host and port are ignored, so a cassette recorded against `localhost:3000` replays against a staging URL.

When a test sends the same request several times, responses are replayed in the order they were recorded. After the last one, the last response is repeated. A list fetched before and after adding an item therefore replays correctly.

Request headers are not compared.

## Generated Test Data

A replay has to send the same requests the recording sent. A test that makes up a random name on every run breaks that:

```js
const name = `user-${randomUUID().slice(0, 6)}`   // user-e6e196 when recording, user-caaf60 on replay
I.sendPostRequest('/api/users', { name })           // body differs from the recording: no cassette entry
I.see(name)                                         // the replayed page shows user-e6e196
```

While a test runs, the plugin publishes its state as `store.vcr`:

| value | meaning |
| --- | --- |
| `{ mode: 'record', file }` | the test is being recorded into `file` |
| `{ mode: 'replay', file }` | the test is answered from `file` |
| `null` | no cassette is active |

It is a new object for every cassette. Use it to make generated values repeatable: when a cassette is active, build them from a counter that restarts with each cassette, and keep the random source for normal runs.

```js
import { randomUUID } from 'node:crypto'
import { store } from 'codeceptjs'

let cassette, count

export function uniqueName() {
  if (!store.vcr) return `user-${randomUUID().slice(0, 6)}`
  if (cassette !== store.vcr) [cassette, count] = [store.vcr, 0]
  return `user-${++count}`
}
```

The recording then creates `user-1`, `user-2`, and the replay asks for the same names in the same order.

A replay creates nothing on the backend, so cleanup code that deletes test data by id should be skipped when `store.vcr?.mode === 'replay'`. This matters most when cleanup uses Node's `fetch` or another client the plugin does not intercept: those calls reach the live backend.

## When a Request Is Missing

In replay, a matching request that is not in the cassette is not sent to the backend. It fails as a network error and the request is printed:

```
No cassette entry for GET http://localhost:3000/api/users?page=2 in cassettes/Users/list_users.har. Re-record with: npx codeceptjs run -p vcr:mode=record
```

This usually means the test or the application changed and now sends a request it did not send before. Re-record that test.

## Limitations

- Redirects are recorded hop by hop. In Playwright the page receives the final response under the original URL, so `response.url` in page code shows the first URL.
- Values that change on every run inside a request body (timestamps, random ids) will not match the recording. Make them fixed in the test.
- Lightpanda accepts CDP messages up to 1 MB by default, and closes the connection when a replayed response is larger. Keep large assets (JS bundles, images) out of `match`.
- Requests made with Node's `fetch` or another HTTP client inside test code are not intercepted and always reach the network.
- Playwright with `restart: 'session'` and `session()` contexts were not tested.

See the [plugin reference](/plugins/vcr) for the list of options.
