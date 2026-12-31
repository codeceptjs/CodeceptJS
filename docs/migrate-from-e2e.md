---
permalink: /migrate-from-e2e
title: Migrate from E2E (e2e.com) to CodeceptJS
description: "Move from E2E (e2e.com) to CodeceptJS, an open source alternative with deterministic tests. Actions are scripted, and AI is used only in assertions."
---

# Migrate from E2E (e2e.com) to CodeceptJS

## Start here: what an AI action costs you

E2E is an **AI testing framework** that lets you write a test as a goal: `agent.act('apply the discount code SUMMER')`. A model reads the page and decides what to click. The test is quick to write, but it doesn't say which button must work. The model fills that gap, and it can fill it in two wrong ways:

- **The test passes and proves nothing (false positive).** The model reaches the goal by another path. The button you care about is broken, and the test is green. The E2E docs on self-healing warn about it: "A goal can still pass in a way you didn't intend, for example with a different discount."
- **The test fails and nothing is broken (false negative).** The model picks the wrong control, runs out of steps, or doesn't notice that the action worked. In E2E, a save with no visible confirmation can end the step as `failed`.

The instruction gives you no control over this. You can reword it, but you can't see from the test which element will be used, and neither can a reviewer.

The E2E cache doesn't solve this. It replays the clicks the model chose the first time. By default, when the page changes, the model takes over and chooses again. Such **AI end-to-end tests** are fragile and unreliable: a test can take a different path from one run to the next, and nobody changed it.

CodeceptJS is an open source **E2E alternative** with scripted actions and AI assertions. You don't need to rewrite the tests by hand. We prepared a skill, so you can [let an agent do the migration](#let-an-agent-do-the-migration).

## How CodeceptJS keeps tests reliable

CodeceptJS runs **deterministic tests**: the test names every element, and AI only judges the result.

- Scripted steps in readable language. Every action is a fixed step, such as `I.click('Apply', '#discount')`. No AI chooses the element. You can read the test and know exactly what it does, and every run does the same. When the element is gone, the step fails and shows its locator.
- The same browsers. CodeceptJS runs on [Playwright](/playwright), as E2E does, so you keep Chromium, Firefox, and WebKit. The same steps also run on [WebDriver](/webdriver) and [Puppeteer](/puppeteer).
- Built for agents. An [MCP server and skills](/agents) let a coding agent write, run, and debug tests in a live browser. The result is test code that you review.
- Self-healing that you control. A [healing recipe](/heal) says what to do when a step fails: log in again, close a popup, reload the page. Recipes are code and need no AI. AI healing is optional: it runs only with the `--ai` flag, and it prints the change it suggests for your test.
- AI only in assertions. [`I.decide`](/helpers/decision) judges whether a statement about the page is true. It can't change the page.

### Features in both E2E and CodeceptJS

- [Saved logins](/auth)
- [Several users in one test](/sessions)
- [Network mocking](/playwright) and [API requests](/api)
- [Mobile testing](/mobile)
- [Page objects](/pageobjects)
- [Parallel runs](/parallel)
- [Traces for agents](/aitrace)
- [AI assertions](/assertions#decision-assertions)
- [Lightweight browsers](/alternative-browsers)
- Visual testing, in CodeceptJS through [community helpers](/community-helpers#visual-testing)

### Exploratory testing

E2E has an exploration mode, where an agent uses your app without a test and reports bugs. With CodeceptJS, use [Explorbot](https://github.com/testomatio/explorbot) for **AI exploratory testing**. It is a separate tool that explores your web app, reports what it finds, and saves the flows that passed as CodeceptJS tests. The AI explores once, and you keep scripted tests that run without it.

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

## Let an agent do the migration

Install the skills bundle, point an agent at your project, and ask it to migrate the tests. The **`migrate-e2e-to-codeceptjs`** skill in the [CodeceptJS skills bundle](https://github.com/codeceptjs/skills) does the whole port:

1. Sets up CodeceptJS beside your E2E suite.
2. Runs each E2E test and sees which elements were actually clicked.
3. Writes those clicks as scripted steps and checks them in a live browser.
4. Turns AI assertions into `I.decide`, and exact checks into `I.see`.
5. Runs the full suite and fixes what fails.

If an E2E test passed by clicking something you didn't expect, the agent tells you and asks what the test should do. Your E2E suite keeps running in CI until the port is green.

The agent works only while the tests are written. You review the steps, and the finished tests run without it.

Install the skills from your project directory:

```bash
npx codeceptjs skills install
```

The command works with Claude Code, Codex, Cursor, and other agents.

Then ask: *"Migrate this E2E suite to CodeceptJS."*

`I.decide` needs a [decision model](/ai#configure-decision-models). It is fast and costs a fraction of a cent per check, so you can run it in every CI build.

## Pointers

- [/agents](/agents) for how agents work with CodeceptJS
- [/assertions](/assertions#decision-assertions) for assertions in plain language
- [/heal](/heal) for self-healing tests
- [/locators](/locators) for the ways to name an element
- [Explorbot](https://github.com/testomatio/explorbot) for exploratory testing with AI
