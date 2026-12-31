---
permalink: /agents
title: Agentic Testing
---

# Agentic Testing

CodeceptJS 4 is designed for agent testing. An AI agent (Claude Code, Codex, Cursor, others) writes and fixes your tests by driving the real browser. It runs the same `I.*` commands the test does, reads how the page responds, and keeps only the lines that succeeded.

CodeceptJS ships with its own MCP server and official skills that teach agents best practices in test automation: how to write tests, choose locators, test them live in the browser, and refactor to page objects.

## Essential Setup

Two things make agent testing work: the **skills** that teach the agent CodeceptJS, and the **MCP server** that lets it drive the browser. Set both up once, from your project directory:

```bash
npx codeceptjs init:agent claude
```

Use `codex`, `cursor`, or `opencode` instead of `claude` for other agents, or omit the name to pick from a list. `npx codeceptjs init` offers the same step at the end.

### Manual setup

Install the skills into the project, or for all your projects with `--global`:

```bash
npx codeceptjs skills install
npx codeceptjs skills install --global
```

List available skills with `npx codeceptjs skills` and read one with `npx codeceptjs skills <name>`.

Connect the MCP server (`npx codeceptjs-mcp`).

<!-- tabs -->

**Claude Code**

```bash
claude mcp add codeceptjs -- npx codeceptjs-mcp
```

**Codex**

```bash
codex mcp add codeceptjs -- npx codeceptjs-mcp
```

**Cursor**

Add to `.cursor/mcp.json`:

```json
{ "mcpServers": { "codeceptjs": { "command": "npx", "args": ["codeceptjs-mcp"] } } }
```

<!-- /tabs -->

See [/mcp](/mcp) for full client setup.

## The loop

Whether the agent is writing a new test or fixing an old one, it follows the same cycle.

1. **Open the page.** Run a stub test (new work) or set a breakpoint at the failing step (fix). The browser lands at the right starting point and yields control to the agent.
2. **Read the page.** MCP saves HTML, ARIA, and screenshot of the page to files (and the agent can call the `snapshot` tool to refresh them). The agent reads those files before deciding what to try next, controlling its token usage.
3. **Run a CodeceptJS command.** The agent tries `I.*` commands like `I.click('Add to cart')`, `I.fillField('Email', secret(process.env.EMAIL))`, `I.see('Confirmed')`. On success, that line goes into the test — same syntax.
4. **Check the result.** The response after each command shows the new page state. If the URL changed and the modal opened, the line goes into the verified sequence. If not, the agent reads the page again and tries a different locator or a wait.
5. **Move forward.** The agent looks at the new state and chooses the next command. Steps 2–4 repeat until the scenario is whole.
6. **Commit to the file.** The agent edits the test — replaces `pause()` (new tests) or the broken line (fixes) with the verified sequence — then reruns end-to-end and reads the trace to confirm.

## Why MCP

Without a live browser an agent works in a test/fix/retry loop: it runs a test, watches it fail, guesses a fix from the HTML and the screenshot, and reruns the test hoping it will pass. If a test takes over a minute, that means dozens of minutes and a lot of wasted tokens.

A separate browser doesn't solve this, because **the test runs in a different context than the agent**. What worked in the agent's browser may not work in the test.

CodeceptJS MCP puts the agent inside the running test. It pauses the test, tries locators and actions on the live page, and writes the successful ones to the test file. The agent uses the same [`pause()`](/debugging#interactive-pause) shell as you do.

## What makes CodeceptJS agent-friendly

- **Full HTML access and ARIA snapshots.** Agents see buttons with icons, empty labels, and other elements Playwright MCP's accessibility tree omits.

- **Query HTML directly with CSS, ARIA, Semantic Locators or XPath** Agents can freely run XPath or CSS to efficiently search over HTML.

- **Browser logs and page state as files.** Agents read them with their own file tools and open only what they need.

- **Same locators for tests and agents.** Tests and agents use the same selectors. Agents don't click by coordinates or by element indexes.

- **Built for testing.** Agents work with test scenarios and don't need raw browser commands.

## Skills bundle

Skills teach the agent best practices for using CodeceptJS. Update them regularly to get the latest version.

| Skill | Use case |
|-------|----------|
| `writing-codeceptjs-tests` | Author or extend a scenario. Runs the loop above with a stub-and-pause flow for greenfield work, incremental `run_code` for known flows. |
| `debugging-codeceptjs-tests` | A test is failing or flaky. Reads the trace, decides whether to patch from the trace alone or set a breakpoint on the live page. |
| `ci-fix-tests` | Conservative auto-repair on CI |
| `refactoring-codeceptjs-tests` | Extract page objects, tame long locators, move raw browser code into helpers. Proposes in batches. |
| `codeceptjs-fundamentals` | Obtain actual CodeceptJS knowledge. |
| `codeceptjs-exploration` | Pick a stable locator from messy markup. |
| `codeceptjs-run-analysis` | Read trace artifacts, cluster CI failures into root causes, verify a fix held across many traces. |
| `codeceptjs-auth` | Authorize efficiently with `auth` plugin. |

To move an existing suite, use the migration skill for your framework: [Cypress](/migrate-from-cypress), [TestCafe](/migrate-from-testcafe), [Protractor](/migrate-from-protractor), [Java Selenium](/migrate-from-java), or [e2e](/migrate-from-e2e).

## Next

- [Writing Tests with an Agent](/agents-writing-tests)
- [Fixing Tests with an Agent](/agents-fixing-tests), locally and on CI
- [What the Agent Sees](/aitrace)
- [MCP Server](/mcp): all tools and client setup
- [Skills repository](https://github.com/codeceptjs/skills)
