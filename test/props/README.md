# Core property tests

Run `npm run test:props` for 100 cases per property. Set `PBT_RUNS=1000` for a longer run. Each property runs serially in the same dedicated Node process, separate from Mocha. No server or browser is required.

To reproduce a failure, use the property name printed immediately before the failure and the seed and path reported by fast-check. For example,

```sh
PBT_SEED=731 npm run test:props -- hooks
PBT_SEED=731 PBT_PATH=0 npm run test:props -- hooks
```

The examples in `run.js` pin minimized regressions before random generation. Keep the input generator and pinned examples unchanged while replaying a shrink path.

Each property exports a pair containing an arbitrary and an async check. The runner watches for unhandled and late-handled rejections through two additional event loop turns and bounds each case with a real-time watchdog. It cannot detect arbitrary detached promises that never settle. Explicitly release deferred work, await the observable completion, and check timer ownership when adding cases.


The worker property replaces Node's Worker constructor with event emitters and advances a fake clock. It checks the real launcher, event handlers, exit accounting and timer cleanup. The pause properties use in-memory readline streams or a deferred external driver. The effect properties exercise callback errors, nested optional and soft assertions, and retry exhaustion.

The step properties use core function steps with the real recorder and trace listeners. `lateStep` holds the first test's work open until the second test is running, then releases it. The assertions cover framework scheduling and reporting. A reset cannot cancel user code already running.

`listenerErrors` checks the dispatcher's reporting contract. Event dispatch is synchronous. A listener that returns a rejected promise is logged, even after it has unsubscribed. Work that must delay or fail a test belongs on the recorder chain.

`listenerTasks` queues tasks from listeners of `test.started`, `test.passed` and `test.failed` next to the real helpers listener. A task that fails there is printed, and the test keeps its own result. Only a terminal error on `test.started`, such as a closed browser, fails the test.

The interruption cases in `interruption.js` release timed-out work during recovery, reset queues during retries, and trace dynamically queued tasks through Mocha completion. Nested `within` and `session` cases use a lifecycle stub to measure cleanup order, listener counts, and asynchronous session shutdown. Run a single property with `npm run test:props -- lateInjection`, `dynamicQueue`, `scopes`, `retryBoundary`, or `afterCleanup`.

The data properties check row identity through discovery, cloning, and result aggregation. They generate masked collisions, skipped examples, partial Gherkin titles, and Unicode artifact names. The CLI regression in `test/runner/data_identity_test.js` checks actual execution counts and JUnit output in sequential and worker modes.

## Retry and timeout model

`models/retry.js` defines the allowed commands and their effects on the reference state. Each case starts with a running attempt. A rejection or timeout moves it to waiting if a retry remains. The terminal states are passed, failed, timedOut and cancelled. The model keeps expired attempts so that a later command can settle them during a retry or after completion.

| Command | Effect |
| --- | --- |
| `resolve` | Finish the current attempt successfully |
| `reject` | Fail the current attempt |
| `advance` | Advance virtual time across deadlines and retry delays |
| `reset` | Start a clean queue and check that abandoned work cannot modify it |
| `release` | Resolve or reject the oldest expired attempt |

Run `npm run test:props -- retryLifecycle` to compare the recorder with this model after each command. The model uses a 10 ms attempt and a 3 ms retry delay. `retryBudget` varies these durations against a scenario deadline. `retryHookDeadline` holds a retry callback past that deadline. `retryPolicy` checks rule selection, callback counts and exhaustion. `timeoutPrecedence` checks hard, explicit and soft limits under a scenario cap.

`retryReporting` feeds repeated attempts for colliding data rows through the retry and result listeners. Each row must retain exactly one final result.

## State models and core boundaries

| Model | Properties | Observable behavior |
| --- | --- | --- |
| `models/timeout.js` | `timeoutLifecycle`, with separate `timeoutHooks` checks | Two queued steps share one budget. The clock advances to just before, exactly at, or just after the deadline. Late work settles during the next scenario. |
| `models/recorder.js` | `ordering`, `sessions` | Failures skip work until recovery. Explicit nesting preserves a same-name session, while restarting it replaces its queue. |
| `models/scopes.js` | `scopes`, with separate `sessionLifecycle` and `pageScopes` checks | Nested scopes unwind in reverse order. Reused sessions start and stop once. Page-object steps retain their parents across awaits and failures. |

`outlineExecution` runs parsed examples with tables and doc strings. `stepLoading` exercises step definition factories, registry changes and temporary globals. `bddPause` controls an external pause driver and observes BDD events on success and failure.

`assertionReuse` checks both assertion directions and reuses the same instance to detect changes to earlier errors. `locatorChain` evaluates XPath on an in-memory XML document after every command and compares the selected nodes with an array filter.

## Healing

The healing properties run the real heal plugin, recorder and Mocha wrapper with function steps. `models/heal.js` predicts which steps and fixes run and which error reaches Mocha.

| Property | Observable behavior |
| --- | --- |
| `healedScenarios` | Consecutive scenarios share one plugin. A healed step continues the scenario. An error without a working fix fails the test at its own step, whatever recipes the next steps have. `healLimit` starts over in each scenario. |
| `healedScopes` | Steps heal inside nested `tryTo`, `hopeThat`, `retryTo` and `within`. A failed heal leaves the scope usable, so later steps run and heal. |
| `healedHooks` | Steps heal in `Before`, `After`, `BeforeSuite` and `AfterSuite`. |
| `healRecipes` | Recipes are filtered by step, `when`, error, grep and URL, and sorted by priority. |

`retryRule` adds a recorder retry rule, as the Playwright and Puppeteer helpers do. Failed asynchronous steps take a different path in the recorder without it.
