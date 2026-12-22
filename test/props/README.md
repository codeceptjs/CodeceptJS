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

The interruption cases in `interruption.js` release timed-out work during recovery, reset queues during retries, and trace dynamically queued tasks through Mocha completion. Nested `within` and `session` cases use a lifecycle stub to measure cleanup order, listener counts, and asynchronous session shutdown. Run a single property with `npm run test:props -- lateInjection`, `dynamicQueue`, `scopes`, `retryBoundary`, or `afterCleanup`.

The data properties check row identity through discovery, cloning, and result aggregation. They generate masked collisions, skipped examples, partial Gherkin titles, and Unicode artifact names. The CLI regression in `test/runner/data_identity_test.js` checks actual execution counts and JUnit output in sequential and worker modes.
