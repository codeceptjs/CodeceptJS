---
permalink: /web-server
title: Web Server
description: "Start the application under test together with CodeceptJS. The webServer option runs your start command, waits until the app responds, and stops it after the tests."
---

# Web Server

Use the `webServer` option to start your application together with the tests. CodeceptJS runs your start command, waits until the app responds, runs the tests and stops the app. You need one terminal and one command, on your machine and on CI.

## Setup

Add `webServer` to `codecept.conf.js`, with the command that starts the app and the address where it opens:

```js
const url = 'http://localhost:3000'

export const config = {
  tests: './*_test.js',
  helpers: {
    Playwright: { url, browser: 'chromium' },
  },
  webServer: {
    command: 'npm run start',
    url,
  },
}
```

Then run the tests as usual:

```
npx codeceptjs run
```

```
Starting web server: npm run start

Login --
  ✔ user can sign in in 1204ms

  OK  | 1 passed   // 2s
```

`webServer` doesn't set the address for the tests. They open the `url` of the helper, so the example uses one constant for both.

Common commands and their default addresses:

| App | `command` | `url` |
| :--- | :--- | :--- |
| Vite, dev server | `npx vite` | `http://localhost:5173` |
| Vite, production build | `npx vite build && npx vite preview` | `http://localhost:4173` |
| Next.js | `npx next build && npx next start` | `http://localhost:3000` |
| Angular | `npx ng serve` | `http://localhost:4200` |
| Rails | `bin/rails server` | `http://localhost:3000` |
| Laravel | `php artisan serve` | `http://127.0.0.1:8000` |
| Django | `python manage.py runserver` | `http://127.0.0.1:8000` |

## Use a Running App

If `url` already responds, CodeceptJS uses that app and doesn't run `command`. Keep the app open in another terminal while you write tests, and each run starts faster:

```
Reusing web server at http://localhost:3000
```

An app that was running before the tests keeps running after them.

CodeceptJS doesn't check which app responds. If another project uses the same port, the tests open that project.

## Test a Deployed App

Set `enabled` to `false` when the tests use an app that is already deployed. In this example, `BASE_URL` switches the tests to another address and turns the local server off:

```js
const url = process.env.BASE_URL || 'http://localhost:3000'

export const config = {
  helpers: {
    Playwright: { url, browser: 'chromium' },
  },
  webServer: {
    command: 'npm run start',
    url,
    enabled: !process.env.BASE_URL,
  },
}
```

```
BASE_URL=https://staging.example.com npx codeceptjs run
```

## Continuous Integration

With `webServer` in the config, a CI job needs no step that starts the app in the background and waits for it:

```yaml
- run: npm ci
- run: npm run build
- run: npx codeceptjs run
```

If the job starts the app in its own way, such as a service container, turn `webServer` off there with `enabled: !process.env.CI`. See [Continuous Integration](/continuous-integration) for complete examples.

## Start Several Services

Pass an array to start an API and a frontend. Each service starts after the previous one responds, and they stop in reverse order:

```js
webServer: [
  {
    command: 'npm run start',
    cwd: '../api',
    url: 'http://localhost:4000/health',
    env: { PORT: '4000', NODE_ENV: 'test' },
  },
  {
    command: 'npm run start',
    url: 'http://localhost:3000',
    env: { API_URL: 'http://localhost:4000' },
  },
],
```

## Prepare Data

The app starts before the [`bootstrap`](/bootstrap) hook and stops after `teardown`, so both hooks can send requests to it:

```js
async bootstrap() {
  await fetch('http://localhost:3000/test/seed', { method: 'POST' })
}
```

Put what the app needs before it starts, such as database migrations, into the command: `npm run db:migrate && npm run start`.

## Parallel Runs

[`run-workers`](/parallel) and `run-multiple` start the app once, before `bootstrapAll`, and all workers use it. The app stops after `teardownAll`.

`shell` and the [MCP server](/mcp) start the app too. `dry-run` and `check` start it only with the `--bootstrap` option.

## Options

| Option | Default | Description |
| :--- | :--- | :--- |
| `command` | required | Shell command that starts the app |
| `url` | required | Address that CodeceptJS requests until the app responds |
| `enabled` | `true` | Set to `false` to skip `webServer` |
| `timeout` | `60000` | Time to wait for `url`, in milliseconds |
| `cwd` | config directory | Directory where `command` runs, relative to the config file |
| `env` | `{}` | Environment variables added to the current ones |

## Troubleshooting

If the app doesn't start, no tests run, and CodeceptJS prints the last 20 lines of the app's output. Run with `--debug` to see all of its output, marked with `[webServer]`.

### exited with code 0 before the URL was ready

The command has to run as long as the app does. Remove options that send the app to the background, for example use `docker compose up` without `-d`.

### exited with another code

The app failed to start. Read its output below the error, and run the command by hand in the same directory.

### did not respond within 60000ms

- Compare the port in `url` with the port in the app's output.
- Use the same host as the app prints. An app on `localhost` may not respond on `127.0.0.1`.
- Point `url` to a fast page. CodeceptJS waits one second for each response and then tries again.
- Increase `timeout` if the command builds the app first.

### Tests start too early

Any HTTP response means that the app is ready, including 404 and 500. Set `url` to an address that doesn't respond until the app can be used.

### The app stays after the tests

CodeceptJS stops the command and every process it started, also after Ctrl+C. It sends `SIGTERM` and, if the app still runs after 5 seconds, `SIGKILL`. An app that was running before the tests is left alone.
