---
permalink: /playwright
title: Testing with Playwright
---

# Testing with Playwright

Playwright is a Node library to automate the [Chromium](https://www.chromium.org/Home), [WebKit](https://webkit.org/) and [Firefox](https://www.mozilla.org/en-US/firefox/new/) browsers as well as [Electron](https://www.electronjs.org/) apps with a single API. It enables **cross-browser** web automation that is **ever-green**, **capable**, **reliable** and **fast**.

Playwright was built similarly to [Puppeteer](https://github.com/puppeteer/puppeteer), using its API and so is very different in usage. However, Playwright has cross browser support with better design for test automation.

Take a look at a sample test:

```js
I.amOnPage('https://github.com')
I.click('Sign in', '//html/body/div[1]/header')
I.see('Sign in to GitHub', 'h1')
I.fillField('Username or email address', 'something@totest.com')
I.fillField('Password', '123456')
I.click('Sign in')
I.see('Incorrect username or password.', '.flash-error')
```

It's readable and simple and working using Playwright API!

## Setup

To start you need CodeceptJS with Playwright packages installed

```bash
npm install codeceptjs playwright --save
```

Or see [alternative installation options](https://codecept.io/installation/)

> If you already have CodeceptJS project, just install `playwright` package and enable a helper it in config.

And a basic project initialized

```sh
npx codeceptjs init
```

You will be asked for a Helper to use, you should select Playwright and provide url of a website you are testing.

## Configuring

Make sure `Playwright` helper is enabled in `codecept.conf.js` config:

```js
{ // ..
  helpers: {
    Playwright: {
      url: "http://localhost",
      show: true,
      browser: 'chromium'
    }
  }
  // ..
}
```

> Turn off the `show` option if you want to run test in headless mode.
> If you don't specify the browser here, `chromium` will be used. Possible browsers are: `chromium`, `firefox` and `webkit`

To point `firefox` at a custom build instead of the bundled one, pass `executablePath` under the
`firefox` key:

```js
  helpers: {
    Playwright: {
      url: "http://localhost",
      browser: 'firefox',
      firefox: {
        executablePath: '/path/to/firefox'
      }
    }
  }
```

Useful with a build like [invisible_playwright](https://github.com/feder-cr/invisible_playwright),
patched at the source level for a realistic fingerprint, for sites that detect the default Chromium
path.

Playwright uses different strategies to detect if a page is loaded. In configuration use `waitForNavigation` option for that:

When to consider navigation succeeded, defaults to `load`. Given an array of event strings, navigation is considered to be successful after all events have been fired. Events can be either:

- `load` - consider navigation to be finished when the load event is fired.
- `domcontentloaded` - consider navigation to be finished when the DOMContentLoaded event is fired.
- `networkidle` - consider navigation to be finished when there are no network connections for at least 500 ms.

```js
  helpers: {
    Playwright: {
      url: "http://localhost",
      show: true,
      browser: 'chromium',
      waitForNavigation: "networkidle0"
    }
  }
```

When a test runs faster than application it is recommended to increase `waitForAction` config value.
It will wait for a small amount of time (100ms) by default after each user action is taken.

> ▶ More options are listed in [helper reference](https://codecept.io/helpers/playwright/).

### Connect to an existing Chromium browser over CDP

Set `cdpConnection: true` when your endpoint speaks the [Chrome DevTools Protocol](https://playwright.dev/docs/api/class-browsertype#browser-type-connect-over-cdp). Put the endpoint under `chromium.browserWSEndpoint`.

```js
export const config = {
  helpers: {
    Playwright: {
      url: process.env.APP_URL,
      browser: 'chromium',
      restart: 'browser',
      chromium: {
        browserWSEndpoint: process.env.CDP_ENDPOINT,
        cdpConnection: true,
      },
    },
  },
}
```

Set `APP_URL` to an address that the remote browser can reach. Pass the complete browser-level WebSocket URL as `CDP_ENDPOINT`, including any path and query string. Keep URLs that contain credentials in a secret store.

In this example, `restart: 'browser'` reconnects for each scenario and CodeceptJS opens a fresh test context. The test context is separate from the browser's existing tabs and profile state. Use [`storageState`](#reusing-auth-state-storagestate) to start scenarios with test authentication. Manage the hosted browser's lifetime separately.

## Writing Tests

Additional CodeceptJS tests should be created with `gt` command:

```sh
npx codeceptjs gt
```

As an example we will use `ToDoMvc` app for testing.

### Actions

Tests consist with a scenario of user's action taken on a page. The most widely used ones are:

- `amOnPage` - to open a webpage (accepts relative or absolute url)
- `click` - to locate a button or link and click on it
- `fillField` - to enter a text inside a field
- `selectOption`, `checkOption` - to interact with a form
- `wait*` to wait for some parts of page to be fully rendered (important for testing SPA)
- `grab*` to get values from page sources
- `see`, `dontSee` - to check for a text on a page
- `seeElement`, `dontSeeElement` - to check for elements on a page

> ℹ All actions are listed in [Playwright helper reference](https://codecept.io/helpers/playwright/).\*

All actions which interact with elements can use **[CSS or XPath locators](https://codecept.io/locators/#css-and-xpath)**. Actions like `click` or `fillField` can locate elements by their name or value on a page:

```js
// search for link or button
I.click('Login')
// locate field by its label
I.fillField('Name', 'Miles')
// we can use input name
I.fillField('user[email]', 'miles@davis.com')
```

You can also specify the exact locator type with strict locators:

```js
I.click({ css: 'button.red' })
I.fillField({ name: 'user[email]' }, 'miles@davis.com')
I.seeElement({ xpath: '//body/header' })
```

### Interactive Pause

It's easy to start writing a test if you use [interactive pause](/basics#debug). Just open a web page and pause execution.

```js
Feature('Sample Test')

Scenario('open my website', ({ I }) => {
  I.amOnPage('http://todomvc.com/examples/react/')
  pause()
})
```

This is just enough to run a test, open a browser, and think what to do next to write a test case.

When you execute such test with `codeceptjs run` command you may see the browser is started

```
npx codeceptjs run --steps
```

After a page is opened a full control of a browser is given to a terminal. Type in different commands such as `click`, `see`, `fillField` to write the test. A successful commands will be saved to `./output/cli-history` file and can be copied into a test.

A complete ToDo-MVC test may look like:

```js
Feature('ToDo')

Scenario('create todo item', ({ I }) => {
  I.amOnPage('http://todomvc.com/examples/react/')
  I.dontSeeElement('.todo-count')
  I.fillField('What needs to be done?', 'Write a guide')
  I.pressKey('Enter')
  I.see('Write a guide', '.todo-list')
  I.see('1 item left', '.todo-count')
})
```

### Grabbers

If you need to get element's value inside a test you can use `grab*` methods. They should be used with `await` operator inside `async` function:

```js
import assert from 'assert'
Scenario('get value of current tasks', async ({ I }) => {
  I.fillField('.todo', 'my first item')
  I.pressKey('Enter')
  I.fillField('.todo', 'my second item')
  I.pressKey('Enter')
  let numTodos = await I.grabTextFrom('.todo-count strong')
  assert.equal(2, numTodos)
})
```

### Within

In case some actions should be taken inside one element (a container or modal window or iframe) you can use `within` block to narrow the scope.
Please take a note that you can't use within inside another within in Playwright helper:

```js
await within('.todoapp', () => {
  I.fillField('.todo', 'my new item')
  I.pressKey('Enter')
  I.see('1 item left', '.todo-count')
  I.click('.todo-list input.toggle')
})
I.see('0 items left', '.todo-count')
```

### Each Element <Badge text="Since 3.3" type="warning"/>

Usually, CodeceptJS performs an action on the first matched element.
In case you want to do an action on each element found, use the special function `eachElement` which comes from [eachElement](https://codecept.io/plugins/#eachelement) plugin.

`eachElement` function matches all elements by locator and performs a callback on each of those element. A callback function receives [ElementHandle instance](https://playwright.dev/docs/api/class-elementhandle) from Playwright API. `eachElement` may perform arbitrary actions on a page, so the first argument should by a description of the actions performed. This description will be used for logging purposes.

Usage example

```js
await eachElement(
  'tick all checkboxes',
  'input.custom-checkbox',
  async (el, index) => {
    await el.check();
  });
);
```

> ℹ Learn more about [eachElement plugin](/plugins/#eachelement)

## Multi Session Testing

To launch additional browser context (or incognito window) use `session` command.

```js
Scenario('I try to open this site as anonymous user', ({ I }) => {
  I.amOnPage('/')
  I.dontSee('Agree to cookies')
  session('anonymous user', () => {
    I.amOnPage('/')
    I.see('Agree to cookies')
  })
})
```

> ℹ Learn more about [multi-session testing](/basics/#multiple-sessions)

## Electron Testing

CodeceptJS allows you to make use of [Playwright's Electron flavor](https://playwright.dev/docs/api/class-electron).
To use this functionality, all you need to do is set the browser to `electron` in the CodeceptJS configuration file and, according to the [Playwright BrowserType API](https://playwright.dev/docs/api/class-browsertype#browser-type-launch), set the launch options to point to your Electron application.

`main.js` - main Electron application file

```js
import { app, BrowserWindow } from 'electron'

function createWindow() {
  const window = new BrowserWindow({ width: 800, height: 600 })
  window.loadURL('https://example.com')
}

app.whenReady().then(createWindow)
```

`codecept.conf.js` - CodeceptJS configuration file

```js
import path from 'path'
import electron from 'electron'

export const config = {
  helpers: {
    Playwright: {
      browser: 'electron',
      electron: {
        executablePath: electron,
        args: [path.join(__dirname, 'main.js')],
      },
    },
  },
  // rest of config
}
```

Sometimes, the Electron app is built with [electron-forge](https://www.electronforge.io/), then configuring may a bit different.

- First, you should run your electron-forge command to build and pack your app.
- Then, you would find `index.js` file inside `.webpack/main/index.js`

`codecept.conf.js` - CodeceptJS configuration file

```js
import path from 'path'
import electron from 'electron'

export const config = {
  helpers: {
    Playwright: {
      browser: 'electron',
      electron: {
        executablePath: electron,
        args: [path.join(__dirname, '.webpack/main/index.js')],
      },
    },
  },
  // rest of config
}
```

### Headless Mode

With Electron, headless mode must be set when creating the window. Therefore, CodeceptJS's `show` configuration parameter will not work. However, you can set it in the `main.js` file as shown below:

```js
function createWindow() {
  const window = new BrowserWindow({ width: 800, height: 600, show: false })
  window.loadURL('https://example.com')
}
```

## Device Emulation

Playwright can emulate browsers of mobile devices. Instead of paying for expensive devices for mobile tests you can adjust Playwright settings so it could emulate mobile browsers on iPhone, Samsung Galaxy, etc.

Device emulation can be enabled in CodeceptJS globally in a config or per session.

Playwright contains a [list of predefined devices](https://playwright.dev/docs/emulation#devices) to emulate, for instance this is how you can enable iPhone 6 emulation for all tests:

```js
import { devices } from 'playwright';

helpers: {
  Playwright: {
    // regular config goes here
    emulate: devices['iPhone 6'],
  }
}
```

To adjust browser settings you can pass [custom options](https://github.com/microsoft/playwright/blob/master/docs/src/api/class-browsercontext.md)

```js
helpers: {
  Playwright: {
    // regular config goes here
    // put on mobile device
    emulate: { isMobile: true, deviceScaleFactor: 2 }
  }
}
```

To enable device emulation for a specific test, create an additional browser session and pass in config as a second parameter:

```js
import { devices } from 'playwright'

Scenario('website looks nice on iPhone', () => {
  session('mobile user', devices['iPhone 6'], () => {
    I.amOnPage('/')
    I.see('Hello, iPhone user!')
  })
})
```

## API Requests

CodeceptJS has [REST](/helpers/rest) and [GraphQL](/helpers/graph-ql) helpers to perform requests to external APIs. This may be helpful to implement [data management](https://codecept.io/data/) strategy.

However, Playwright since 1.18 has its own [API for making request](https://playwright.dev/docs/api/class-apirequestcontext#api-request-context-get). It uses cookies from browser session to authenticate requests. So you can use it via [`makeApiRequest`](/helpers/playwright#makeapirequest) method:

```js
I.makeApiRequest('GET', '/users')
```

It is also possible to test JSON responses by adding [`JSONResponse`](/helpers/json-response) and connecting it to Playwright:

```js
// inside codecept.conf.js
{
  helpers: {
    Playwright: {
      // current config
    },
    JSONResponse: {
      requestHelper: 'Playwright',
    }
  }
}
```

This helper provides you methods for [API testing](/api). For instance, you can check for status code, data inclusion and structure:

```js
I.makeApiRequest('GET', '/users/1')
I.seeResponseCodeIs(200)
I.seeResponseContainsKeys(['user'])
```

This way you can do full fledged API testing via Playwright.

## Accessing Playwright API

To get [Playwright API](https://playwright.dev/docs/api/class-playwright) inside a test use `I.usePlaywrightTo` method with a callback.

`usePlaywrightTo` passes in an instance of Playwright helper from which you can obtain access to main Playwright classes:

- [`browser`](https://playwright.dev/docs/api/class-browser)
- [`browserContext`](https://playwright.dev/docs/api/class-browsercontext)
- [`page`](https://playwright.dev/docs/api/class-page)

To keep test readable provide a description of a callback inside the first parameter.

```js
I.usePlaywrightTo('emulate offline mode', async ({ browser, browserContext, page }) => {
  // use browser, page, context objects inside this function
  await browserContext.setOffline(true)
})
```

Playwright commands are asynchronous so a callback function must be async.

A Playwright helper is passed as argument for callback, so you can combine Playwright API with CodeceptJS API:

```js
I.usePlaywrightTo('emulate offline mode', async Playwright => {
  // access internal objects browser, page, context of helper
  await Playwright.browserContext.setOffline(true)
  // call a method of helper, await is required here
  await Playwright.click('Reload')
})
```

## Mocking Network Requests <Badge text="Since 3.1" type="warning"/>

Network requests & responses can be mocked and modified. Use `mockRequest` which strictly follows [Playwright's `route` API](https://playwright.dev/docs/api/class-browsercontext#browser-context-route).

```js
I.mockRoute('/api/**', route => {
  if (route.request().postData().includes('my-string'))
    route.fulfill({ body: 'mocked-data' });
  else
    route.continue();
});

I.mockRoute('**/*.{png,jpg,jpeg}', route => route.abort());

// To disable mocking for a route call `stopMockingRoute`
// for previously mocked URL
I.stopMockingRoute('**/*.{png,jpg,jpeg}'
```

To master request intercepting [use `route` object](https://playwright.dev/docs/api/class-route) object passed into mock request handler.

## Instant Animations

Enable `instantAnimations` to cut the time a test spends waiting for animations:

```js
helpers: {
  Playwright: {
    url: 'http://localhost:3000',
    instantAnimations: true,
  },
}
```

`instantAnimations` runs CSS transitions, CSS animations and Web Animations 1000 times faster on every page and tab. Playwright waits for an element to stop moving before clicking it, so a click on an element inside a 3 second transition takes about 100ms instead of 3 seconds. `transitionend` and `animationend` events still fire.

* Chromium only. Firefox and WebKit ignore the option.
* `setTimeout`, `setInterval` and JavaScript-driven animations (like jQuery `animate`) keep their speed.
* Not applied inside cross-origin iframes that Chromium runs in a separate process (site isolation).

## Video <Badge text="Since 3.1" type="warning"/>

Playwright may record videos for failed tests. This can be enabled in a config with `video: true` option:

```js
export const config = {
  helpers: {
    Playwright: {
      // ...
      video: true,
    },
  },
}
```

When a test fails and video was enabled a video file is shown under the `artifacts` section in the error message:

```
-- FAILURES:

  1) GitHub
       open:

  Scenario Steps:
  - I.amOnPage("https://gothub11.com/search") at Test.<anonymous> (./github_test.js:16:5)

  Artifacts:
  - screenshot: /home/davert/projects/codeceptjs/examples/output/open.failed.png
  - video: /home/davert/projects/codeceptjs/examples/output/videos/5ecf6aaa78865bce14d271b55de964fd.webm
```

Open video and use it to debug a failed test case. Video helps when running tests on CI. Configure your CI system to enable artifacts storage for `output/video` and review videos of failed test case to understand failures.

## Screencast

For richer evidence than helper-level `video`, enable the [`screencast`](https://codecept.io/plugins/#screencast) plugin. It uses Playwright's `page.screencast` API (Playwright >= 1.59) to record WebM video with optional burned-in action captions and a standalone `.srt` subtitle track.

```js
plugins: {
  screencast: {
    enabled: true,
    on: 'fail',
  }
}
```

`on: 'fail'` (default) deletes the recording when the test passes; `on: 'test'` keeps every test's video.

`captions: true` (default) burns `I.click()` / `I.fillField()` annotations into the video via `page.screencast.showActions()`. `subtitles: true` writes a standalone `.srt` file alongside the video — VLC and most players auto-load it.

```js
plugins: {
  screencast: {
    enabled: true,
    on: 'test',
    captions: true,
    subtitles: true,
  }
}
```

![](https://user-images.githubusercontent.com/220264/131644090-38d1ca55-1ba1-41fa-8fd1-7dea2b7ae995.png)

CLI usage:

    npx codeceptjs run -p screencast
    npx codeceptjs run -p screencast:on=test
    npx codeceptjs run -p screencast:on=test;captions=false;subtitles=true

The recording is attached to the test as `test.artifacts.screencast`; the `.srt` (when enabled) is attached as `test.artifacts.subtitle`.

> Enabling helper-level `video: true` **and** the `screencast` plugin produces two independent recordings (one in `output/videos/`, one in `output/screencast/`). Pick one.

## Trace 

If video is not enough to discover why a test failed a [trace](https://playwright.dev/docs/trace-viewer) can be recorded.

![](https://user-images.githubusercontent.com/220264/128403246-7e1b9b33-9ce2-42d5-b87b-b8749d5d7a78.png)

Inside a trace you get screenshots, DOM snapshots, console logs, network requests and playwright commands logged and showed on a timeline. This may help for a deep debug of a failed test cases. Trace file is saved into ZIP archive and can be viewed with Trace Viewer built into Playwright.

Enable trace with `trace: true` option in a config:

```js
export const config = {
  helpers: {
    Playwright: {
      // ...
      trace: true,
    },
  },
}
```

When a test fails and trace was enabled, a trace file is shown under the `artifacts` section in the error message:

```
-- FAILURES:

  1) GitHub
       open:

  Scenario Steps:
  - I.amOnPage("https://gothub11.com/search") at Test.<anonymous> (./github_test.js:16:5)

  Artifacts:
  - screenshot: /home/davert/projects/codeceptjs/examples/output/open.failed.png
  - trace: /home/davert/projects/codeceptjs/examples/output/trace/open.zip
```

Use Playwright's trace viewer to analyze the trace:

```
npx playwright show-trace {path-to-trace-file}
```

For instance, this is how you can read a trace for a failed test from an example:

```
npx playwright show-trace /home/davert/projects/codeceptjs/examples/output/trace/open.zip
```

## Capturing Code Coverage

Code coverage can be captured, by enabling the `coverage` plugin in `codecept.config.js`.

```js
{
  plugins: {
    coverage: {
      enabled: true
    }
  }
}
```

Once all the tests are completed, `codecept` will create and store coverage in `output/coverage` folder, as shown below.

![](<(https://github.com/codeceptjs/CodeceptJS/assets/7845001/3b8b81a3-7c85-470c-992d-ecdc7d5b4a1e)>)

Open `index.html` in your browser to view the full interactive coverage report.

![](https://github.com/codeceptjs/CodeceptJS/assets/7845001/f45607ed-dbe8-4ed4-9b21-01ce25288d22)

![](https://github.com/codeceptjs/CodeceptJS/assets/7845001/c821ce45-6590-4ace-b7ae-2cafb3a4e532)

## Extending Helper

To create custom `I.*` commands using Playwright API you need to create a custom helper.

Start with creating an `MyPlaywright` helper using `generate:helper` or `gh` command:

```sh
npx codeceptjs gh
```

Then inside a Helper you can access `Playwright` helper of CodeceptJS.
Let's say you want to create `I.grabDimensionsOfCurrentPage` action. In this case you need to call `evaluate` method of `page` object

```js
// inside a MyPlaywright helper
async grabDimensionsOfCurrentPage() {
  const { page } = this.helpers.Playwright;
  await page.goto('https://www.example.com/');
  return page.evaluate(() => {
    return {
      width: document.documentElement.clientWidth,
      height: document.documentElement.clientHeight,
      deviceScaleFactor: window.devicePixelRatio
    }
  })
}
```

The same way you can also access `browser` object to implement more actions or handle events. For instance, you want to set the permissions, you can approach it with:

```js
// inside a MyPlaywright helper
async setPermissions() {
  const { browser } = this.helpers.Playwright;
  const context = browser.defaultContext()
  return context.setPermissions('https://html5demos.com', ['geolocation']);
}
```

> [▶ Learn more about BrowserContext](https://github.com/microsoft/playwright/blob/master/docs/src/api/class-browsercontext.md)

> [▶ Learn more about Helpers](https://codecept.io/helpers/)

## Timezone change

Sometimes it's useful to test browser in different timezones. You can configure timezone in Playwright helper configuration:

```js
// In codecept.conf.js
helpers: {
  Playwright: {
    browser: 'chromium',
    // Set timezone for all tests
    contextOptions: {
      timezoneId: 'America/Phoenix'
    }
  }
}
```

Other context options: https://playwright.dev/docs/api/class-browser#browser-new-context

## Configuring CI

### GitHub Actions

Playwright can be added to GitHub Actions using [official action](https://github.com/microsoft/playwright-github-action). Use it before starting CodeceptJS tests to install all dependencies. It is important to run tests in headless mode ([otherwise you will need to enable xvfb to emulate desktop](https://github.com/microsoft/playwright-github-action#run-in-headful-mode)).

```yml
# from workflows/tests.yml
- uses: microsoft/playwright-github-action@v1
- name: run CodeceptJS tests
  run: npx codeceptjs run
```

## Reusing Auth State (storageState) <Badge text="Since 3.7.5" type="warning"/>

Use Playwright's native `storageState` to start tests already authenticated.
Pass either a JSON file path or a state object to the Playwright helper; CodeceptJS forwards it directly to Playwright (no pre-checks).

**Sensitive**: A storage state contains session cookies, auth tokens and may contain localStorage / IndexedDB application data. Treat it like a secret: do not commit it to git, encrypt or store it in a secure CI artifact store.

Reference: https://playwright.dev/docs/auth#reuse-authentication-state

**Limitation**: If a Scenario is declared with a `cookies` option (e.g. `Scenario('My test', { cookies: [...] }, ({ I }) => { ... })`), those cookies are used to initialize the context and any helper-level `storageState` is ignored (no merge). Choose one mechanism per Scenario.

Minimal examples:

```js
// File path
helpers: { Playwright: { url: 'http://localhost', browser: 'chromium', storageState: 'authState.json' } }

// Inline object
import state from './authState.json' with { type: 'json' };
helpers: { Playwright: { url: 'http://localhost', browser: 'chromium', storageState: state } }
```

Scenario with explicit cookies (bypasses configured storageState):

```js
const authCookies = [{ name: 'session', value: 'abc123', domain: 'localhost', path: '/', httpOnly: true, secure: false, sameSite: 'Lax' }]
Scenario('Dashboard (authenticated)', { cookies: authCookies }, ({ I }) => {
  I.amOnPage('/dashboard')
  I.see('Welcome')
})
```

Helper snippet:

```js
import fs from 'fs'

// Grab current state as object
const state = await I.grabStorageState()
// Persist manually (sensitive file!)
fs.writeFileSync('authState.json', JSON.stringify(state))

// Include IndexedDB (Playwright >= 1.51) if your app relies on it (e.g. Firebase Auth persistence)
const stateWithIDB = await I.grabStorageState({ indexedDB: true })
fs.writeFileSync('authState-with-idb.json', JSON.stringify(stateWithIDB))
```

## Visual Regression Snapshots

Playwright's native visual comparison engine (`pixelmatch` and `ssim-cie94`, automatic frame stability checks, animation disabling, caret hiding, element masking, custom CSS injection, lossless `.webp`, and non-image text/binary snapshots) is built directly into the `Playwright` helper — no third-party visual plugin is required.

It works identically across **standard BDD (`Feature` / `Scenario`)**, **Gherkin BDD (`*.feature` with `Scenario` and `Scenario Outline`)**, and **parallel `run-workers`**.

### Page & Element Visual Snapshots

Use `I.matchScreenshot()` for full/viewport page comparisons and `I.matchElementScreenshot()` for scoped elements:

```js
Feature('Homepage')

Scenario('matches visual baselines', ({ I }) => {
  I.amOnPage('/')

  // Auto-named baseline: <testFile>-snapshots/<feature>-<scenario>-1-<browser>-<platform>.png
  I.matchScreenshot()

  // Named PNG or lossless WebP with masking and custom CSS
  I.matchScreenshot('landing.png', {
    fullPage: true,
    maxDiffPixels: 100,
    threshold: 0.2,
    mask: ['.live-clock', { role: 'status' }],
    maskColor: '#FF00FF',
    stylePath: './screenshot.css',
  })
  I.matchScreenshot('landing.webp')

  // Element screenshot (supports any CodeceptJS locator, within(), iframes, or Playwright Locator)
  I.matchElementScreenshot('.hero', 'hero.png', { maxDiffPixelRatio: 0.01 })
})
```

### Non-Image Snapshots

Use `I.matchSnapshot()` to compare text, JSON, ARIA snapshots, or binary buffers using Playwright's native snapshot comparators:

```js
Scenario('matches text and ARIA snapshots', async ({ I }) => {
  I.amOnPage('/')
  const heading = await I.grabTextFrom('.hero__title')
  I.matchSnapshot(heading, 'hero-title.txt')

  const aria = await I.grabAriaSnapshot('.navigation')
  I.matchSnapshot(aria, 'nav-aria.yml')
})
```

### Generating & Updating Baselines

On the first local run when a baseline does not exist yet, Playwright captures a stable screenshot, writes the baseline into `<testFile>-snapshots/`, and fails the run with `A snapshot doesn't exist at ..., writing actual.` so you can review and commit the baseline. Subsequent runs compare against it and pass.

To generate or update baselines in a single pass, pass `-u` / `--update-snapshots` (or set `CODECEPT_UPDATE_SNAPSHOTS`):

```sh
# Generate or overwrite all baselines
npx codeceptjs run -u
npx codeceptjs run --update-snapshots

# Works with Gherkin features and parallel workers
npx codeceptjs run --features -u
npx codeceptjs run-workers 4 -u

# Granular update modes via environment variable
CODECEPT_UPDATE_SNAPSHOTS=changed npx codeceptjs run
CODECEPT_UPDATE_SNAPSHOTS=missing npx codeceptjs run
```

Supported `updateSnapshots` modes (precedence: per-call option → `-u`/`--update-snapshots` → `CODECEPT_UPDATE_SNAPSHOTS` → `snapshots.updateSnapshots` config → default):

| Mode | Behavior |
| :--- | :--- |
| `default` | Local default. Writes missing baselines and fails the run once; fails on visual diffs. |
| `none` | CI default (when `CI` is set). Never writes baselines; fails on missing baselines or diffs. |
| `missing` | Writes missing baselines and passes; fails on diffs against existing baselines. |
| `changed` | Writes missing baselines and updates baselines that exceed diff tolerance, passing. |
| `all` | Writes missing baselines and updates every baseline whose bytes differ, passing. |

### Using with Gherkin BDD

`I.matchScreenshot()`, `I.matchElementScreenshot()`, and `I.matchSnapshot()` work directly inside Gherkin step definitions. Baselines are stored next to each `.feature` file in `<file>.feature-snapshots/`, and every `Scenario Outline` example row automatically receives a distinct baseline name (`...-example-1-...`, `...-example-2-...`).

```gherkin
# features/visual.feature
Feature: Visual Regression

  Scenario: Home page matches baseline
    Given I open "/"
    Then the page should match snapshot "home.png"
    And the ".hero" element should match snapshot "hero.png"

  Scenario Outline: Routes match unnamed baselines
    Given I open "<route>"
    Then the page should match its baseline snapshot

    Examples:
      | route    |
      | /        |
      | /pricing |
```

```js
// step_definitions/steps.js
const { I } = inject()

Given('I open {string}', route => {
  I.amOnPage(route)
})

Then('the page should match snapshot {string}', name => {
  I.matchScreenshot(name, { mask: ['.clock'] })
})

Then('the page should match its baseline snapshot', () => {
  I.matchScreenshot({ mask: ['.clock'] })
})

Then('the {string} element should match snapshot {string}', (locator, name) => {
  I.matchElementScreenshot(locator, name)
})
```

Run with:

```sh
npx codeceptjs run --features -u   # generate baselines
npx codeceptjs run --features      # verify baselines
```

### Configuration Options

Configure global defaults under `helpers.Playwright.snapshots` in `codecept.conf.js`. Any option can be overridden per call.

```js
helpers: {
  Playwright: {
    url: 'http://localhost:3000',
    browser: 'chromium',
    snapshots: {
      // Optional: store all baselines in a central directory instead of colocated *-snapshots folders
      dir: './snapshots',
      // Optional: customize baseline file paths (Playwright snapshotPathTemplate tokens)
      // pathTemplate: '{snapshotDir}/{testFileDir}/{testFileName}/{arg}{-projectName}{-platform}{ext}',
      // Optional: override the browser segment in snapshot filenames
      // projectName: 'desktop-chrome',
      type: 'png',               // 'png' | 'webp'
      animations: 'disabled',    // 'disabled' | 'allow'
      caret: 'hide',             // 'hide' | 'initial'
      scale: 'css',              // 'css' | 'device'
      threshold: 0.2,            // 0..1 perceived color difference per pixel
      maxDiffPixels: 0,          // acceptable differing pixel count
      maxDiffPixelRatio: 0,      // acceptable differing pixel ratio (0..1)
      comparator: 'pixelmatch',  // 'pixelmatch' | 'ssim-cie94'
      stylePath: './screenshot.css', // string | string[] CSS file(s) applied during capture
      mask: ['.live-clock'],     // CodeceptJS or Playwright locators masked on every capture
      maskColor: '#FF00FF',
      fullPage: false,
      omitBackground: false,
      timeout: 5000,
    },
  },
}
```

Supported `pathTemplate` placeholders: `{snapshotDir}`, `{testDir}`, `{testFileDir}`, `{testFileName}`, `{testFilePath}`, `{testName}`, `{arg}`, `{projectName}`, `{-projectName}`, `{platform}`, `{-platform}`, `{snapshotSuffix}`, `{-snapshotSuffix}`, `{ext}`.

### Failure Artifacts

When a snapshot comparison fails, CodeceptJS saves diagnostic files under `<output>/snapshots/<testFile>/`:

- `*-expected.<ext>` — baseline image/text
- `*-actual.<ext>` — captured screenshot/value
- `*-diff.<ext>` — visual pixel diff highlighting changed pixels
- `*-previous.<ext>` — previous unstable frame (when the page never stabilized before timeout)

All paths are attached to `test.artifacts` and printed in the failure summary.

> **Tip**: Browser rendering differs across operating systems, fonts, and hardware. Generate and verify baselines in the same environment (for example, inside Docker or your CI container).
