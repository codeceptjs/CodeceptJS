---
permalink: /agents-writing-tests
title: Writing Tests with an Agent
description: Write CodeceptJS tests with an AI agent. Prepare the project, describe a scenario and review the test before you commit it.
---

# Writing Tests with an Agent

You describe a scenario. The agent goes through it in a real browser and saves the steps that worked as a CodeceptJS test. You review the test and commit it.

## Before you start

1. [Connect your agent](/agents#essential-setup) with `npx codeceptjs init:agent`.
2. Start your app, and check that `url` in `codecept.conf.js` points to it.
3. If the scenario needs a login, set up the [auth plugin](/auth). The agent will use your `login()` and won't fill in the login form in every test.

## Describe the scenario

Name the start page, the user and the expected result:

> Write a test for checkout. Start at /cart as a customer. The order should be confirmed.

Always include the expected result, because the agent turns it into the assertion.

## How the agent works

The agent opens the start page and pauses there. It reads the page, clicks "Checkout", sees the payment form appear and keeps that line. If a button isn't found, it reads the page again and tries another locator. This goes on until the order is confirmed. Then it writes the steps to the file and runs the whole test from the start.

The browser is hidden by default. To watch, ask the agent to show it.

The agent stops and asks you when it can't decide, for example which of two "Save" buttons you mean.

## The finished test

The agent saves a regular test file:

```js
Feature('Checkout')

Before(({ login }) => login('customer'))

Scenario('customer pays for an order', ({ I }) => {
  I.amOnPage('/cart')
  I.click('Checkout')
  I.fillField('Email', 'customer@example.com')
  I.click('Pay now', '.payment')
  I.see('Order confirmed', '.confirmation')
})
```

The test runs without AI, and you can edit it like any other test.

## Check it before you commit

Run the test and read its steps:

```bash
npx codeceptjs run --grep "customer pays" --steps
```

| Look for | Why |
|---|---|
| The last step checks your expected result | A test that ends with a click passes even when the feature is broken |
| Buttons and fields are found by their text | `I.click('Pay now')` survives a redesign, `I.click('div.css-1x2y > button')` doesn't |
| No `I.wait(5)` | A fixed wait slows down every run. Use `I.waitForElement` |
| Passwords come from environment variables | They must not end up in git. See [Secrets](/secrets) |

[`npx @codeceptjs/lint`](/lint) finds fixed waits, forgotten `pause()` calls and exposed passwords for you.

## Check results without a locator

Some outcomes are hard to pin to a locator: "checkout form has all required fields", "success message is shown". Describe them in plain language with the [Decision helper](/assertions#decision-assertions):

```js
I.decide([
  'order summary lists the purchased items',
  'success message is shown',
])
```

The agent tries the statement on the live page and keeps it only if it passes. The test then checks it on every run.

Unlike the other steps, this one calls a model while the test runs. To use it, [configure a decision model](/ai#configure-decision-models) and enable the Decision helper. Models like [Jev](https://openrouter.ai/typesafe/jev-1.13) are built for this. They answer in a fraction of a second and cost a fraction of a cent per request, so you can run them on every CI build.

## Prepare the project

The agent reads your project first and reuses what it finds:

- [Page objects](/pageobjects): the agent calls their methods.
- [Data objects](/data): the agent creates test data through the API.
- Two or three good tests: the agent follows their style.
- [Lint hook](/lint#blocking-bad-edits-by-an-ai-agent): blocks bad edits before they are saved.
