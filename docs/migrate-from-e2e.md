---
permalink: /migrate-from-e2e
title: Migrate from E2E to CodeceptJS
---

# Migrate from E2E to CodeceptJS

## Start here: what an AI action costs you

[E2E](https://e2e.com/docs) lets you write a test as a goal: `agent.act('apply the discount code SUMMER')`. A model reads the page and decides what to click. The test is quick to write, but it doesn't say which button must work. The model fills that gap, and it can fill it in two wrong ways:

- **The test passes and proves nothing (false positive).** The model reaches the goal by another path. The button you care about is broken, and the test is green. The E2E docs [warn about it](https://e2e.com/docs/self-healing): "A goal can still pass in a way you didn't intend, for example with a different discount."
- **The test fails and nothing is broken (false negative).** The model picks the wrong control, runs out of steps, or doesn't notice that the action worked. In E2E, a save with no visible confirmation [can end the step as `failed`](https://e2e.com/docs/agent-steps).

The instruction gives you no control over this. You can reword it, but you can't see from the test which element will be used, and neither can a reviewer.

The E2E cache doesn't solve this. It replays the clicks the model chose the first time. By default, when the page changes, the model takes over and chooses again. **Such tests are fragile and unreliable**: a test can take a different path from one run to the next, and nobody changed it.

E2E has already recorded the clicks, so you can turn them into a scripted test. We prepared a skill for that: [let an agent do the migration](#let-an-agent-do-the-migration).

## How CodeceptJS keeps tests reliable

- **Scripted steps in readable language.** Every action is a fixed step, such as `I.click('Apply', '#discount')`. No AI chooses the element. You can read the test and know exactly what it does, and every run does the same. When the element is gone, the step fails and shows its locator.
- **The same browsers.** CodeceptJS runs on [Playwright](/playwright), as E2E does, so you keep Chromium, Firefox, and WebKit. The same steps also run on [WebDriver](/webdriver) and [Puppeteer](/puppeteer).
- **Built for agents.** An [MCP server and skills](/agents) let a coding agent write, run, and debug tests in a live browser. The result is test code that you review.
- **Self-healing that you control.** A [healing recipe](/heal) says what to do when a step fails: log in again, close a popup, reload the page. Recipes are code and need no AI. AI healing is optional: it runs only with the `--ai` flag, and it prints the change it suggests for your test.
- **AI only in assertions.** [`I.decide`](/helpers/decision) judges whether a statement about the page is true. It can't change the page.

### Features in both E2E and CodeceptJS

| Feature | E2E | CodeceptJS |
|---|---|---|
| Saved logins | `test.setup` sessions | [`auth` plugin](/auth) |
| Two users in one test | `launch()` from `@e2e-dev/core` | [`session()`](/sessions) |
| Network mocking | `browser.route` | [`I.mockRoute`](/playwright) |
| API requests | `request` | [REST and GraphQL helpers](/api) |
| Mobile apps | `@e2e-dev/mobile` | [Appium helper](/mobile) |
| Page objects | Classes and fixtures | [Page objects](/pageobjects), injected into tests |
| Parallel runs | `--workers`, `--shard` | [`run-workers`, `--shard`](/parallel) |
| Traces for agents | `trace.md` | [`aiTrace` plugin](/aitrace) |
| Decision models | `@e2e-dev/decision` | [`I.decide`](/assertions#decision-assertions) |
| Lightweight browsers | Lightpanda, Moli | [Lightpanda, Obscura, Moli](/alternative-browsers) |
| Visual testing | `toHaveScreenshot` | [Community helpers](/community-helpers#visual-testing) |

### Features only in CodeceptJS

| Feature | Use |
|---|---|
| [Healing recipes](/heal) | Recover from known failures with code, without a model |
| [Interactive pause](/debugging#interactive-pause) | Stop a test and type steps into a live browser |
| [Gherkin](/bdd) | Run `.feature` files, with steps written in CodeceptJS |
| [WebDriver](/webdriver) | Run web tests on Selenium Grid and WebDriver clouds |
| [`vcr` plugin](/plugins/vcr) | Record HTTP traffic once and replay it, so a slow or broken backend doesn't fail the test |
| [Property-based testing](/property-based-testing) | Write a rule once and check it after every step of every test |
| [Test linter](/lint) | Find fixed sleeps, `if` in tests, and plain-text passwords before the run |

## Comparison

The original test in E2E:

```ts
// E2E
import { test } from 'e2e';

test('applies a discount', async ({ app, agent }) => {
  await app.open('/cart');
  await agent.act('apply the discount code SUMMER');
  await agent.assert('the discount is applied to the order total');
});
```

Will look in CodeceptJS:

```js
// CodeceptJS
Scenario('applies a discount', ({ I }) => {
  I.amOnPage('/cart');
  I.fillField('Discount code', 'SUMMER');
  I.click('Apply', '#discount');
  I.decide('the discount is applied to the order total');
});
```

The goal became two steps, and the assertion kept its text. The test now says which `Apply` button it clicks. The page has two, and the E2E test never mentioned it.

## How the migration works

### 1. Run the E2E test

Run the test with a trace page. By default, E2E keeps one only for tests that fail or are flaky:

```bash
npx e2e run tests/cart.e2e.ts --trace on
```

The test must pass. A failed run doesn't show you the right clicks.

### 2. See what was actually clicked

The trace page `.e2e/results/<test>/trace.md` lists the actions under each instruction:

```text
2. ✓ `agent.act` "apply the discount code SUMMER"
   - type "SUMMER" into textbox "Discount code"
   - tap button "Apply" (2 of 2)
   - screen: 2 changes since step 1 at `/cart`, 13 nodes
     - `changed status "Order total" text="Total: $36.00 (10% off)" (was: status "Order total" text="Total: $40.00")`
```

The cache in `.e2e/cache/*.json` has the same actions with the details of each element. This entry is shortened:

```json
{
  "actions": [
    {
      "name": "type",
      "target": { "role": "textbox", "name": "Discount code" },
      "value": "SUMMER"
    },
    {
      "name": "tap",
      "target": { "role": "button", "name": "Apply", "position": { "index": 1, "of": 2 } }
    }
  ],
  "recordedFor": { "testId": "tests/cart.e2e.ts::applies%20a%20discount" }
}
```

Not every step gets a cache entry. A step that changed nothing visible, or had no check after it, isn't saved. Use the trace page for those.

**Compare the clicks with what the test should check.** If the model took a path you didn't mean, the E2E test was passing for the wrong reason. Script the path you meant.

### 3. Write the actions as steps

| Recorded in E2E | CodeceptJS |
|---|---|
| `tap` on `button "Apply"` | `I.click('Apply')` |
| `type` into `textbox "Discount code"` | `I.fillField('Discount code', 'SUMMER')` |
| `typeSecret` | `I.fillField('Password', secret(process.env.PASSWORD))` |
| `select` | `I.selectOption('Country', 'France')` |
| `check` | `I.checkOption('I agree')` or `I.uncheckOption('I agree')` |
| `press` | `I.pressKey('Enter')` |
| `navigate` | `I.amOnPage('/cart')` |
| `"testId": "save"` | `I.click('[data-testid="save"]')` |
| `"position": { "index": 1, "of": 2 }` | Several elements match, so add a context: `I.click('Apply', '#discount')` |
| `tapAt` with a point | No element was recorded. Find it on the page and use its locator |

Turn on [strict mode](/element-selection) in the browser helper. A locator that matches several elements then fails the step instead of clicking the first one:

```js
helpers: {
  Playwright: { url: 'http://localhost:3000', strict: true },
}
```

E2E tests written with locators, such as `screen.getByRole('button', 'Add').tap()`, already name their elements. They convert line by line.

### 4. Keep AI in the assertions

The [Decision helper](/helpers/decision) replaces `agent.assert`. In most cases the statement needs no changes:

| E2E | CodeceptJS |
|---|---|
| `agent.assert('the discount is applied')` | `I.decide('the discount is applied')` |
| `agent.assert(..., { vision: true })` | `I.decideVisually(...)` |
| `agent.waitFor('the report is ready')` | `I.waitForText('Report ready')`, then `I.decide('the report is ready')` |
| `agent.extract('order total', { schema })` | `await I.grabTextFrom('.total')`, or `await I.extract('order total', schema)` |
| `expect(locator).toHaveText('10% off')` | `I.see('10% off', '.total')` |
| `expect(browser).toHaveURL('/orders')` | `I.seeInCurrentUrl('/orders')` |

`I.decide` asks a decision model how likely the statement is to be true, and passes when the probability reaches the `confidence` you set. To enable it, [configure a decision model](/ai#configure-decision-models):

```js
export default {
  ai: {
    decisionModel: {
      model: openrouter.evaluationModel('typesafe/jev-1.13'),
      confidence: 0.8,
    },
  },
  helpers: {
    Playwright: { url: 'http://localhost:3000', strict: true },
    Decision: {},
  },
}
```

A decision is still a model's judgment. Choose the assertion by what you check:

- **Use `I.decide` for meaning**: "the form explains what went wrong".
- **Use `I.see` for exact values**: `I.see('Total: $36.00')`.
- **Wait for the content before `I.decide`.** It reads the page once.

### 5. Run it

```bash
npx codeceptjs run --steps
```

Every action is printed as it runs, and every run performs the same actions:

```text
applies a discount
  I am on page "/cart"
  I fill field "Discount code", "SUMMER"
  I click "Apply", "#discount"
  I decide "the discount is applied to the order total"
```

When a button is renamed, the test fails on that line. You decide whether it's a bug or a change to the test.

## Let an agent do the migration

The agent works only while the tests are written. It proposes the steps, you review them, and the finished tests run without it.

The **`migrate-e2e-to-codeceptjs`** skill in the [CodeceptJS skills bundle](https://github.com/codeceptjs/skills) does the whole port:

1. Inventories the E2E tests and sets up CodeceptJS beside them.
2. Runs each E2E test and reads the recorded actions from the trace and the cache.
3. Reports the tests where the recorded clicks don't match the goal.
4. Writes the actions as scripted steps and checks each locator on the live page.
5. Moves `agent.assert` to `I.decide`, and exact checks to `I.see*`.
6. Runs the full suite.

Your E2E suite keeps running in CI until the port is green.

Install the bundle in Claude Code:

```text
/plugin marketplace add codeceptjs/skills
/plugin install codeceptjs@codeceptjs-skills
```

Or any other agent:

```bash
npx skills add codeceptjs/skills
```

Then ask: *"Migrate this E2E suite to CodeceptJS."*

## Pointers

- [/assertions](/assertions#decision-assertions) for decision assertions and their options
- [/locators](/locators) for semantic, ARIA, and `locate()` locators
- [/element-selection](/element-selection) for strict mode and choosing one of several matches
- [/auth](/auth) for the plugin that replaces `test.setup` sessions
- [/agents](/agents) for how the agent and MCP loop works
- [/mobile](/mobile) for tests of iOS and Android apps
- [E2E documentation](https://e2e.com/docs) for the [cache](https://e2e.com/docs/cache) and [trace page](https://e2e.com/docs/debugging)
