---
permalink: /property-based-testing
title: Property-Based Testing
---

# Property-Based Testing

A test checks what its author thought of. A **property** is a rule about the whole application, written once and checked after every step of every test: *Escape closes an open dialog*, *clicking a tab selects it*, *Save sends a successful request*. Your existing tests become the input, properties become extra assertions running in the background.

```js
// properties/dialogs.js
Property('Escape closes an open dialog')
  .when(step => step.name === 'pressKey' && step.args[0] === 'Escape')
  .before(async ({ I }) => ({ dialogs: await I.grabNumberOfVisibleElements({ role: 'dialog' }) }))
  .check(({ I, before }) => {
    if (!before.dialogs) return
    I.dontSeeElement({ role: 'dialog' })
  })
```

Any test that presses Escape with a dialog open now verifies that the dialog closes, without a single change in the test.

## Quick Start

Create `./properties` with the default properties:

```
npx codeceptjs generate:properties
```

Run tests with properties checked:

```
npx codeceptjs run -p properties
```

Or enable the plugin in the config:

```js
plugins: {
  properties: {
    enabled: true,
    specs: './properties/*.js',
  },
}
```

Without the plugin, property files are not loaded and nothing runs.

## Writing Properties

Properties live in their own files (`./properties/*.js` by default), never in tests. `Property` is a global, available even with `noGlobals: true`, and can be imported:

```js
import { Property } from 'codeceptjs'
```

A property is declared with a chain that ends with `.check()`:

```js
Property(name)
  .when(step => boolean)                  // optional
  .url(globs)                             // optional
  .before(async ({ I, helper, step }) => data)    // optional
  .timeout(ms)                            // optional
  .async()                                // optional
  .retry(n)                               // optional
  .warning()                              // optional
  .check(async ({ I, helper, step, before, history }) => { … })
```

| Method | |
|---|---|
| `.when(fn)` | which steps the property applies to; `fn(step)` is synchronous. Default: every acting step |
| `.url(globs)` | page path after the step must match one of the globs ([minimatch](https://github.com/isaacs/minimatch)) |
| `.before(fn)` | runs right before a matching step; its result is passed to `.check()` as `before` |
| `.timeout(ms)` | own time limit instead of the shared check window |
| `.async()` | the check runs in the background, the test does not wait for it |
| `.retry(n)` | re-run a failing check up to `n` times |
| `.warning()` | report as a warning; warnings never fail tests or runs |
| `.check(fn)` | the check; ends the chain and registers the property |

The name identifies a property in reports and in `skip` / `only`, so it must be unique. `Property.skip(name)` declares a property that never runs.

### Checks use CodeceptJS commands

A check observes the page with the same commands tests use. Inside a property `I` has only `see*`, `dontSee*`, `grab*`, `wait*` and `expect*` methods (`I.wait(seconds)` is not available). Calling anything else, like `I.click`, is a property error: properties never change the page.

Prefer ARIA locators, they describe what the user sees and work for native and custom widgets:

```js
Property('at most one modal dialog is open').check(async ({ I }) => {
  const dialogs = await I.grabNumberOfVisibleElements({ role: 'dialog' })
  assert.ok(dialogs <= 1, `${dialogs} dialogs are open`)
})
```

CSS and XPath are fine where ARIA can't express the check:

```js
Property('exactly one tab is selected per tab list').check(({ I }) => {
  I.dontSeeElement({ xpath: '//*[@role="tablist"][count(.//*[@role="tab"][@aria-selected="true"]) != 1]' })
})
```

For data that is not on the page — grabbed values, network — use any assertion library (`assert`, `chai`, `expect`).

### Network and logs

Network and browser logs are read with `I` as well:

* `I.waitForResponse`, `I.waitForRequest` — wait for a request or response
* `I.seeTraffic`, `I.dontSeeTraffic`, `I.grabRecordedNetworkTraffics` — check recorded traffic; the test (or a hook) starts recording with `I.startRecordingTraffic()`
* `I.grabBrowserLogs` — browser console messages since the previous call

```js
import assert from 'assert'

Property('no console errors').check(async ({ I }) => {
  const logs = await I.grabBrowserLogs()
  const error = logs.find(log => log.type() === 'error')
  assert.ok(!error, `console error: ${error?.text()}`)
})
```

### The helper

For anything `I` can't do, `.before()` and `.check()` receive `helper` — the browser helper of the config (Playwright, Puppeteer, WebDriver), the same object a custom helper gets with `this.helpers`. Use it to observe, never to change the page. See [Async checks](#async-checks) for an example.

### Outcomes

* The first failing `I.see*` / `I.dontSee*` / `I.wait*` or a failed assertion is a **violation**. The rest of the check is skipped, as in `tryTo`. The test continues.
* A check exceeding its time is a violation: `property check timed out after 1000ms`.
* Any other error is a **property error** — a bug in the property. It is reported separately; after 3 errors in one test the property is disabled for the rest of that test.

Violations never stop other properties and, unless `failOn` says otherwise, never fail the test.

### The step

`step` is the CodeceptJS step being executed, the same object reporters and listeners get:

| Member | |
|---|---|
| `name`, `args` | step name and its arguments |
| `toCode()` | `I.click("Save")` (secrets masked) |
| `element` | the element the step acted on, or `null` |

The page URL is matched with `.url(globs)`; read it with `I.grabCurrentUrl()` when a check needs it.

### The step's element

`step.element` is the [WebElement](/web-element) the step acted on, preloaded right before the action: `text`, `html` and `attrs` describe it as the user saw it. Steps without an element (`amOnPage`, `pressKey`) have `step.element === null`.

```js
import assert from 'assert'

Property('clicking a tab selects it')
  .when(step => step.name === 'click' && step.element?.attrs?.role === 'tab')
  .check(async ({ I, step }) => {
    const selected = await I.grabAttributeFrom({ role: 'tab', name: step.element.text }, 'aria-selected')
    assert.equal(selected, 'true', `tab "${step.element.text}" is not selected after click`)
  })
```

For a property with `.before()`, `.when()` is also evaluated before the step, where `step.element` is still `null`. Return `true` there when the decision needs the element: `step.element === null || …`.

### History

`history` holds earlier steps of the current test (50 by default, config `history`), as `step` objects:

* `history.steps` — oldest first
* `history.last(n)` — the last `n` steps
* `history.find(fn)` — the most recent step matching `fn`
* `history.filter(fn)` — all matching steps

## Timing

Properties run on acting steps only: steps whose name starts with `see`, `dontSee`, `grab` or `wait` don't trigger them, and commands executed by properties never trigger other properties.

1. Right before the step, `.before()` of matching properties runs.
2. The step runs.
3. Right after it, the checks of matching properties run one after another, all within one **check window** of `checkTimeout` ms (default 1000). A check still running when the window closes is stopped and reported as timed out. A property with `.timeout(ms)` runs after the window with its own limit.
4. The next step starts when the checks are done.

Checks run immediately after the step, so wait for effects that appear later with `I.wait*`:

```js
Property('a toast confirms saving')
  .when(step => step.name === 'click' && step.element?.text === 'Save')
  .timeout(3000)
  .check(({ I }) => I.waitForElement({ role: 'status' }, 2))
```

### Async checks

A check waiting on data rather than on the page can run in the background with `.async()`. The test continues right away; pending async checks are awaited at the end of the test, each up to its timeout, and their violations are reported against the step that caused them. `I` can't be used in async checks, because the test keeps using the browser; `helper` and data prepared in `.before()` can.

`.before()` runs right before the step, so a wait started there can't miss a response the step causes:

```js
import assert from 'assert'

Property('Save sends a successful request')
  .when(step => step.name === 'click' && String(step.args[0]).includes('Save'))
  .before(({ helper }) => ({ response: helper.page.waitForResponse(r => ['POST', 'PUT', 'PATCH'].includes(r.request().method()), { timeout: 5000 }).catch(err => err) }))
  .async()
  .check(async ({ before }) => {
    const res = await before.response
    assert.ok(!(res instanceof Error), 'Save sent no request')
    assert.ok(res.ok(), `${res.request().method()} ${res.url()} returned ${res.status()}`)
  })
```

### Retries

Automatic step retries (`retryFailedStep`) never apply inside properties. Use `.retry(n)` to re-run the whole check when it fails.

## Default Properties

`generate:properties` creates one file per default property. They are ordinary files: edit them, delete what doesn't apply to your app, use them as examples.

| Name | Check |
|---|---|
| `no console errors` | `I.grabBrowserLogs()` has no `error` messages |
| `at most one modal dialog is open` | at most one visible `{ role: 'dialog' }` |
| `Escape closes an open dialog` | Escape with a dialog open closes it |
| `Escape closes an open menu` | Escape with a menu / listbox open closes it |
| `exactly one tab is selected per tab list` | every `tablist` has one `aria-selected="true"` tab |
| `clicking a tab selects it` | a clicked `tab` becomes selected |
| `invalid fields explain why` | every `[aria-invalid=true]` field references a non-empty error message |
| `loading does not get stuck` | a progress bar or `[aria-busy=true]` is not visible for 3 steps in a row |

`I.grabBrowserLogs()` returns the messages since its previous call and clears them, so `no console errors` sees the messages of each step. A test that calls `I.grabBrowserLogs()` itself shares that store: the property sees only messages logged after the test's call, and the test only those after the property's.

## Output and Reporting

Each check runs as a step `Property: <name>` with its commands nested under it. Passing checks are shown only with `--debug` and are not added to the test's steps. A violation is printed under the step that caused it:

```
    I press key "Escape"
   ⚠ property "Escape closes an open dialog": Element "{role: dialog}" is still visible on page.
```

The violating check stays in the test's steps and the test gets a note of type `property`, so reporters show it. A screenshot of the page is saved to `output/properties` (disable with `screenshots: false`).

After the run a summary lists violations by property (identical violations of a property on the same page are grouped with a count and the list of tests), property errors, and properties that never ran. Use `--verbose` to see coverage of passing properties too. The full report with coverage per property (exercised / passed / violated / errors) is written to `output/properties.json`. With `run-workers` each worker writes its part and the main process merges them.

Every violation is emitted as the `property.violation` event and every property error as `property.error`:

```js
import { event } from 'codeceptjs'

event.dispatcher.on(event.property.violation, record => {
  // { property, file, severity, message, test, step: { index, code, url }, screenshot }
})
```

## Failing Tests

By default violations are reported only. The `failOn` option changes that:

* `'none'` (default) — report only, like `hopeThat`.
* `'test'` — a violation fails the test right after the checks of the violating step, so later steps don't run. A violation of an async check fails the test after the next step; one found after the last step is reported but doesn't fail the test.
* `'run'` — tests are not touched, the process exits with code 1 when a property was violated.

```
npx codeceptjs run -p properties:failOn=test
```

Warnings (`.warning()`) never fail tests or runs. To fail a test at a specific point when a property was violated so far, call `properties.noErrors()`, like `hopeThat.noErrors()`:

```js
import { properties } from 'codeceptjs'

Scenario('checkout', ({ I }) => {
  // ...
  properties.noErrors()
})
```

## Configuration

```js
plugins: {
  properties: {
    enabled: true,
    specs: './properties/*.js',
    skip: [],              // property names to disable
    only: [],              // run only these
    failOn: 'none',        // 'none' | 'test' | 'run'
    checkTimeout: 1000,    // ms, shared check window per step
    history: 50,
    screenshots: true,
    outputFile: 'properties.json',
  },
}
```

Options can be passed from the command line as well:

```
npx codeceptjs run -p properties:failOn=run:checkTimeout=2000
```

## Programmatic API

```js
import { properties } from 'codeceptjs'

await properties.load(['./properties/*.js'])
properties.onViolation(record => {})
properties.results()   // { violations, errors, coverage }
properties.reset()     // clear the per-test state: history and violations for noErrors()
```
