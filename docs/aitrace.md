---
permalink: /aitrace
title: What the Agent Sees (AI Trace)
---

# What the Agent Sees (AI Trace)

The `aiTrace` plugin saves the page to files after each step, and the agent reads the ones it needs. You can open the same files to see what the agent saw.

When an agent works through the [MCP server](/mcp), the plugin is on by default. For your own runs, enable it in `codecept.conf.js`:

```js
plugins: {
  aiTrace: {
    enabled: true,
  },
}
```

Or turn it on for one run:

```bash
npx codeceptjs run -p aiTrace
```

## What is saved

Each test gets a folder in `output/`, such as `trace_Checkout__customer_pays_by_card_435bcdf6`. File names start with the step number and include the step name.

| File | What is in it |
|---|---|
| `trace.md` | All steps with links to their files, and the error if the test failed |
| `*_aria.txt` | ARIA snapshot: a short list of headings, fields and buttons with their names. Works in Playwright, Puppeteer and [agentic browsers](/alternative-browsers) |
| `*_page.html` | The full page, one element per line. Scripts, styles and generated class names are removed, `id`, `role`, `aria-*` and `data-*` are kept |
| `*_screenshot.png` | The page as you see it |
| `*_console.json` | Browser console logs |

Cookies and `localStorage` are not saved, because they rarely change between steps. Use the [`pageInfo` plugin](/plugins#pageinfo) for those.

## ARIA and HTML

Many tools give an agent only the ARIA snapshot, because it is small. For the [Bootstrap checkout page](https://getbootstrap.com/docs/5.3/examples/checkout/), it is 2.7 KB instead of 13.7 KB of HTML. The snapshot doesn't show everything. Here is a cart with a delete icon:

```text
- list:
  - listitem:
    - text: Blue shirt $20
    - img
- button "Checkout"
```

The snapshot shows the icon as `img`, with no sign that it can be clicked. The HTML of the same page has it:

```html
<li>Blue shirt <span class="total">$20</span>
  <div class="remove" data-test="remove-item" onclick="this.parentElement.remove()">
```

The agent starts with ARIA and searches the HTML when something is missing. Here it can write a working step: `I.click('[data-test=remove-item]')`.

You can help it: give icons and fields an `aria-label`. The agent finds them at once, and your tests get readable locators.

## Trace file format

`trace.md` is the file to open first:

```markdown
file: /path/to/tests/checkout_test.js
name: customer pays by card
time: 1.41s
---

Error: Clickable element "Place order" was not found by text|CSS|XPath

---

### Step 1: I am on page "/checkout"
  > duration: 0.21s
  > navigated to http://localhost:3000/checkout
  > [HTML](./0000_I_am_on_page_checkout_page.html)
  > [ARIA](./0000_I_am_on_page_checkout_aria.txt)
  > [Screenshot](./0000_I_am_on_page_checkout_screenshot.png)
  > [Browser Logs](./0000_I_am_on_page_checkout_console.json) (0 entries)

### Step 2: I click "Place order"
  > duration: 0.74s
  ...
```

## Save less

By default every step of every test is saved. In long runs, choose what to keep:

| Option | Default | What it does |
|---|---|---|
| `on` | `'step'` | `'fail'` saves only the failed step, `'test'` only the last step of each test |
| `deleteSuccessful` | `false` | Delete traces of passed tests |
| `ignoreSteps` | `[]` | Skip steps by name, such as `[/^grab/, /^wait/]` |
| `captureHTML` | `true` | Save HTML |
| `captureARIA` | `true` | Save ARIA snapshots |
| `captureBrowserLogs` | `true` | Save console logs |
| `captureDebugOutput` | `true` | Add CodeceptJS debug messages to `trace.md` |
| `captureHTTP` | `true` | Link to HAR and Playwright trace files |
| `fullPageScreenshots` | `false` | Save the whole page instead of the visible part |
| `output` | `output` | Folder for traces |

For CI, keep failures only:

```bash
npx codeceptjs run -p aiTrace:on=fail
```

To include network requests, turn on recording in the Playwright helper. `captureHTTP` then adds links to these files:

```js
helpers: {
  Playwright: {
    recordHar: { mode: 'minimal', content: 'embed' },
    trace: 'on',
    keepTraceForPassedTests: true,
  },
}
```

## Private data

The agent sends the files it reads to its AI provider. They contain everything that was on the page:

- Use test accounts without data of real customers.
- Wrap passwords in [`secret()`](/secrets), so they don't appear in logs.
- Keep `output/` out of git.
