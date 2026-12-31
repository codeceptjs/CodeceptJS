# Engine benchmark

Runs `bench_test.js` (10 scenarios: navigation, clicks, forms, a short wait) against each engine and reports the median wall-clock time of the whole `codecept run`, engine startup included.

## Run

Start the test app from the repository root:

```sh
php -S 127.0.0.1:8000 -t test/data/app
```

Kitesurf is not started by the helper. Build and start it following the [Kitesurf README](https://github.com/cloudflare/kitesurf#run-locally) and point `KITESURF_ENDPOINT` at it.

```sh
cd examples/bench
node run-bench.mjs
```

| Variable | Default | |
|---|---|---|
| `BENCH_RUNS` | `3` | runs per engine |
| `BENCH_ENGINES` | all | comma-separated subset, e.g. `Moli,Kitesurf` |
| `SITE_URL` | `http://127.0.0.1:8000` | test app |
| `KITESURF_ENDPOINT` | `http://127.0.0.1:8787` | local Kitesurf engine |
| `OBSCURA_PATH`, `LIGHTPANDA_PATH`, `MOLI_PATH`, `BLOOD_BROWSER_PATH` | `PATH` lookup | engine binaries |

## Results

2026-12-26, Linux x86_64 (Ryzen 7 PRO 8840HS), 7 runs per engine. Blood Browser 0.1.1, Lightpanda 1.0.11, Obscura 0.2.9, Moli 1.1.36, Playwright 1.63 Chromium.

| Engine | Median run | vs Playwright | Typical scenario | Peak engine memory (RSS) | Without shared pages (PSS) |
|---|---|---|---|---|---|
| BloodBrowser | 0.86 s | 5.4x faster | 5–30 ms | 50 MB | 30 MB |
| Lightpanda | 0.91 s | 5.1x faster | 5–50 ms | 36 MB | 34 MB |
| Obscura | 1.08 s | 4.3x faster | 15–55 ms | 49 MB | 45 MB |
| Moli | 1.39 s | 3.3x faster | 40–80 ms | 86 MB | 79 MB |
| Playwright | 4.62 s | 1.0x | 150–775 ms | 1.4 GB | 368 MB |

[Bloodcept](https://github.com/codeceptjs/bloodcept) has the test runner inside, so `run-bench.mjs` does not start it. Run it on the Playwright config:

```sh
SITE_URL=http://127.0.0.1:8000 bloodcept run -c codecept.playwright.bench.js
```

On 2026-12-31 (version 0.1.0, same CPU, 5 runs) it took 1.48 s vs 4.78 s for Playwright. The whole run, test runner included, peaked at 168 MB of RSS vs 1.9 GB for Node.js with Playwright.

Kitesurf was not part of this run. On 2026-11-15 (version 2026.11.9, local `wrangler dev`) it took 5.99 s against 5.65 s for Playwright, with 1.7 GB peak memory. That excludes its engine startup (about 25 s cold), since the helper attaches to a running engine.

The pages of this suite are small. On a React 18 page that renders a 1000-row table, with 5 scenarios of 5 full re-renders each (3 runs), the order changes:

| Engine | Median run | Engine CPU time |
|---|---|---|
| Lightpanda | 1.38 s | 0.7 s |
| BloodBrowser | 2.82 s | 1.8 s |
| Obscura | 4.49 s | 3.9 s |
| Playwright | 5.42 s | 2.4 s |
| Moli | 5.78 s | 5.5 s |

Parallel runs: 16 copies of the suite (160 scenarios) with `run-workers 8`, 3 runs per engine. Every worker starts its own browser.

| Engine | Median run | Peak engine memory (RSS) | Without shared pages (PSS) |
|---|---|---|---|
| Lightpanda | 4.1 s | 182 MB | 63 MB |
| BloodBrowser | 4.2 s | 223 MB | 71 MB |
| Obscura | 4.4 s | 291 MB | 125 MB |
| Moli | 5.2 s | 668 MB | 167 MB |
| Playwright | 16.4 s | 3.7 GB | 710 MB |

Raw CDP timings, with CodeceptJS out of the loop:

| | BloodBrowser | Lightpanda | Obscura | Moli | Chromium |
|---|---|---|---|---|---|
| `Page.navigate` until `load` | 0.8 ms | 1.6 ms | 6.4 ms | 5.7 ms | 6.8 ms |
| `Page.captureScreenshot` after a text change, small page | 1.6 ms | — | 31 ms | 30 ms | 48 ms |
| the same on the React page | 6 ms | — | 144 ms | 154 ms | 48 ms |
| create, lay out and remove 5000 elements | 11 ms | 9 ms | 136 ms | 231 ms | 34 ms |
| JavaScript: recursive `fib(27)` | 8 ms | 2 ms | 2 ms | 2 ms | 2 ms |
| JavaScript: loop of 5M iterations | 87 ms | 17 ms | 3 ms | 17 ms | 18 ms |

Blood Browser interprets JavaScript without a JIT compiler, the other engines run V8.

Kitesurf needs about 215 ms for a navigation (2026-11-15): it starts a fresh isolated page worker on every `Page.navigate` and runs page JavaScript in Boa compiled to WebAssembly. Cloudflare Browser Run was not measured.

## Feature coverage

Shared `test/helper/webapi.js` suite, 342 tests, run locally on 2026-12-26 with Blood Browser 0.1.1, Moli 1.1.30, Lightpanda 1.0.9 and Obscura 0.2.2. 47 skips are common to all CDP engines (iframes, tabs, popups); the last column counts the rest. The Kitesurf row is from CI on 2026-11-15.

| Engine | Passed | Skipped | Engine-specific skips | Main gaps |
|---|---|---|---|---|
| BloodBrowser | 290 | 52 | 5 | Trix editor, multi-paragraph text in Quill |
| Moli | 289 | 53 | 6 | coordinate clicks, upload MIME type, link color |
| Kitesurf | 265 | 71 | ~21 | Quill/Trix/ACE editors, upload, clipboard, Base UI radio |
| Lightpanda | 265 | 77 | 30 | scrolling, coordinate clicks, CSS, clipboard, editors |
| Obscura | 257 | 83 (2 failed) | 36 | upload, clipboard, focus/blur, nested shadow DOM, multi-select, editors |
