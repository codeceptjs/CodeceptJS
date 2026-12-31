---
permalink: /alternative-browsers
title: Testing with Agentic Browsers
description: Run end-to-end tests in agentic browsers like Lightpanda and Obscura. A lightweight headless browser runs functional tests up to 5 times faster than Chromium.
---

# Testing with Agentic Browsers

**Agentic browsers** are headless browsers made for AI agents and automation. They run the JavaScript of your app like Chromium does, but most of them start in milliseconds and need a fraction of its memory.

Most end-to-end tests check that a form is saved or an error is shown. A **light browser** is enough for them and runs them faster. Keep Playwright for the tests that need a full browser.

CodeceptJS supports five **neo-browsers**: [Lightpanda](/lightpanda), [Obscura](/obscura), [Moli](/moli), [Blood Browser](/blood-browser) and [Kitesurf](/kitesurf). All browsers in CodeceptJS share the same API.

Take a look at a sample test:

```js
I.amOnPage('/checkout')
I.fillField('Email', 'customer@example.com')
I.click('Pay now', '.payment')
I.see('Order confirmed', '.confirmation')
```

The same test runs in Playwright and in any **agentic browser**. You only swap the helper in the config.

::: warning Experimental
The helpers for these browsers are experimental. Keep a Playwright or WebDriver job for compatibility-critical tests.
:::

## Setup

To start you need a CodeceptJS project with tests that already run in Playwright. If you don't have one, begin with the [Quickstart](/quickstart).

Then choose a **lightweight headless browser** and install it as its page describes:

| Browser | Speed | Peak memory (RSS) | Screenshots | Video |
| --- | --- | --- | --- | --- |
| [Lightpanda](/lightpanda) | 5.1x faster | 36 MB | text layout only | no |
| [Obscura](/obscura) | 4.3x faster | 49 MB | yes | yes |
| [Moli](/moli) | 3.3x faster | 86 MB | yes | yes |
| [Blood Browser](/blood-browser) | 5.4x faster | 50 MB | yes | limited |
| [Kitesurf](/kitesurf) | about the same | 1.7 GB, or in the cloud | yes | yes |
| Playwright, Chromium | 1x | 1.4 GB | yes | yes |

Start with Lightpanda. If you need real screenshots, take Obscura or Moli.

Bloodcept is a **light browser** and a test runner in one file. It runs your tests without Node.js, which suits short CI jobs. It has [its own setup](/bloodcept).

> The numbers come from [our benchmark](https://github.com/codeceptjs/CodeceptJS/tree/4.x/examples/bench) of 10 short scenarios, run in December 2026 (Kitesurf in November). On large single-page apps the gap is smaller, so measure your own suite.

## Configuring

Keep Playwright in your main config. Add a second config for the **light browser** and run only a part of the suite there.

Tag the functional tests:

```js
Scenario('customer pays for an order', ({ I }) => {
  // ...
}).tag('@light')
```

Create `codecept.light.conf.js` next to the main config. It takes everything from the main config and replaces only the browser:

```js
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

Run the tagged tests in the light browser and everything else in Playwright:

```sh
npx codeceptjs run -c codecept.light.conf.js
npx codeceptjs run --grep @light --invert
```

The helper starts the browser before the first test and stops it after the last one. With [`run-workers`](/parallel) every worker gets its own browser. Only a local [Kitesurf](/kitesurf#local-engine) has to be started by hand.

### Cookies Between Tests

The helpers clean cookies after each test, as well as localStorage and sessionStorage of the last opened page. Two options change that:

- `keepCookies: true` keeps cookies and still cleans storage.
- `keepBrowserState: true` keeps cookies and doesn't clean storage.

If several workers connect to one browser through `endpoint`, they share its cookies, and a test that ends in one worker logs out the others. Let the helper start a browser per worker, or set `keepCookies: true`.

## Choosing Tests

Move **functional tests** to an **agentic browser** and leave the rest on Playwright:

| Run in an agentic browser | Keep on Playwright |
| --- | --- |
| Forms and validation | Layout, styles and visual checks |
| Creating, editing and deleting records | iframes (`switchTo`), several tabs, popups |
| Search, filters, lists | `dragAndDrop`, `moveCursorTo` |
| Login, roles, redirects | Firefox, WebKit and exact Chromium behavior |
| One scenario with many inputs | `usePlaywrightTo`, `mockRoute` |

To find tests that use actions the browser doesn't have, do a dry run. It doesn't open a browser:

```sh
npx codeceptjs dry-run -c codecept.light.conf.js --steps --grep '.*'
```

A test that fails with `I.switchTo is not a function` stays on Playwright. Run the others in both browsers, and tag only those that pass in both.

> Your own API and database calls are real even in a dry run, so use a test environment.

### Moving Tests with an Agent

The [CodeceptJS skills](/agents#essential-setup) include `migrate-to-lightweight-browsers`, which teaches your AI agent to move tests to a **lightweight browser**: Lightpanda, Obscura or Moli. The agent:

- finds the tests that fit and runs them in both browsers
- shows you the list and tags the tests only after you approve it
- measures how much time and memory you save

Tests that don't fit stay on Playwright unchanged, and the agent reports the reason.

## Writing Tests

Tests are written the same way as for [Playwright](/playwright#writing-tests), with the same actions and locators. To see all actions of the browser you configured:

```sh
npx codeceptjs list -c codecept.light.conf.js
```

A **headless browser for AI agents** has no window, so you can't watch a test run. Write a new test in Playwright, and tag it when it passes in both browsers.

### Debugging

When a test fails, turn on the [`aiTrace`](/aitrace) plugin. It saves the page after each step, so you or your agent can see what was there:

```sh
npx codeceptjs run -c codecept.light.conf.js -p aiTrace
```

Then run the same test in Playwright. If it passes there, the agentic browser is the cause: remove the tag and leave the test on Playwright.

## Configuring CI

Many **light browsers** fit on one small CI machine. In our benchmark, 160 scenarios on 8 workers took 4.1 s and 182 MB of memory in Lightpanda vs 16.4 s and 3.7 GB in Playwright.

Run the two configs as separate jobs on every push. The light job doesn't need `npx playwright install`, only the binary of the browser. Download a fixed version of it, so a new release doesn't break your build.

Once a day or before a release, run the whole suite in Playwright. This finds bugs that a **neo-browser** misses, such as a broken layout:

```sh
npx codeceptjs run
```

> ▶ See [Continuous Integration](/continuous-integration) for ready workflows.
