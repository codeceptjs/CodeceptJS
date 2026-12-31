---
permalink: /agents-fixing-tests
title: Fixing Tests with an Agent
description: Let an agent fix failed tests on your machine and on CI, and tell an outdated test from a real bug.
---

# Fixing Tests with an Agent

When a test fails, CodeceptJS can save the page as it was at that moment. The agent uses it to find the cause and tries the fix in a real browser before it changes your test.

## Save failures

Turn on [AI Trace](/aitrace) in `codecept.conf.js`:

```js
plugins: {
  aiTrace: {
    enabled: true,
    on: 'fail',
  },
}
```

Each failed test gets its own folder in `output/`, with the error, a screenshot, the HTML and the browser console. Open `trace.md` there to see it yourself.

## Fix a test on your machine

Name the failed test:

> Fix the failing test "customer pays for an order".

The agent opens the trace, runs the test up to the failed step and tries a fix on the open page. When the fix works, it changes the file and runs the whole test again. You get a diff such as:

```diff
-  I.click('Place order')
+  I.click('Pay now', '.payment')
```

## Review the fix

The agent can't always tell an outdated test from a bug in the app, so check what happened:

| What happened | What it means | What to do |
|---|---|---|
| A button was renamed | The test is outdated | Accept the fix |
| The login page opened instead | The session expired, or a password is missing | Fix the [login](/auth), leave this test as it is |
| The page loaded too slowly | The test needs to wait | Accept `I.waitForElement`, reject `I.wait(5)` |
| The server returned an error | A bug in the app | Report it, leave the test as it is |
| The price is $18 instead of $20 | A bug or a new price | Find out before you accept |

Check every diff that changes `I.see`: it can hide a bug.

## Fix a test without an agent

Pause the test at the failed step:

```bash
npx codeceptjs run --grep "customer pays" -p pause:on=fail
```

The browser stays open, and you can try steps in the terminal until one works. The prompt already starts with `I.`, so type only `click('Pay now', '.payment')`. See [Debugging](/debugging#pause-plugin).

## Fix tests on CI

The agent can also run after a failed build. The `ci-fix-tests` skill replaces outdated locators and adds missing waits, then reruns the failed tests. It doesn't change the config, page objects or helpers, and undoes edits that don't help.

The job saves a report and a patch. The build stays red until you apply the patch.

Commit the skills, so that CI uses the same version as you do:

```bash
npx codeceptjs skills install --agent claude-code --yes
git add .claude/skills
```

Add `ANTHROPIC_API_KEY` to the repository secrets, then create the workflow:

```yaml
# .github/workflows/e2e.yml
name: e2e

on: [push]

permissions:
  contents: read

jobs:
  test:
    runs-on: ubuntu-latest
    timeout-minutes: 45
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 22
          cache: npm
      - run: npm ci
      - run: npx playwright install --with-deps chromium

      - name: Run tests
        id: tests
        run: npx codeceptjs run -p aiTrace:on=fail
        env:
          HEADLESS: true

      - name: Repair failed tests
        if: failure() && steps.tests.outcome == 'failure'
        continue-on-error: true
        timeout-minutes: 15
        run: |
          npm install --global @anthropic-ai/claude-code
          claude -p "Read .claude/skills/ci-fix-tests/SKILL.md and follow it to repair the CodeceptJS tests that failed in this job. Traces are in output/." \
            --allowedTools "Read,Edit,Write,Glob,Grep,Bash(npx codeceptjs run *),Bash(npx codeceptq *),Bash(git checkout -- *),Bash(git diff *)"
          git diff > output/ci-fix.patch
        env:
          HEADLESS: true
          ANTHROPIC_API_KEY: ${{ secrets.ANTHROPIC_API_KEY }}

      - name: Show the report
        if: failure() && steps.tests.outcome == 'failure'
        run: |
          if [ -f output/ci-fix.md ]; then cat output/ci-fix.md >> "$GITHUB_STEP_SUMMARY"; fi

      - uses: actions/upload-artifact@v4
        if: failure()
        with:
          name: e2e-output
          path: output/
```

- `aiTrace:on=fail` saves the page of the failed step. Without it the agent has only an error message.
- `--allowedTools` lets the agent edit files, run CodeceptJS and undo its edits. Everything else is refused.
- For another agent, replace `claude -p` with its non-interactive command, such as `codex exec`.

The report, `output/ci-fix.md`, appears on the summary page of the job:

| Status | Meaning |
|---|---|
| `SUCCESS_FULL` | All failed tests pass with the patch |
| `SUCCESS_PARTIAL` | Some pass, and no new ones fail |
| `NO_IMPROVEMENT` | The edits did not help and were undone |
| `REGRESSED` | The edits broke something and were undone |

Download the `e2e-output` artifact, review the patch as you would any other fix, and apply it:

```bash
git apply ci-fix.patch
```

Keep in mind:

- When many tests fail at once, the app usually didn't start or a login expired. Check that first.
- The agent runs code from the branch with your API key. Use it only for branches of your own repository.

To repair a step while the test runs, without changing the file, use [self-healing](/heal).
