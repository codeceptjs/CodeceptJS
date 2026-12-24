import { execFile } from 'child_process'
import fs from 'fs'
import http from 'http'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import { expect } from 'chai'
import { chromium } from 'playwright'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const runner = path.join(__dirname, '../../bin/codecept.js')

function findChromiumExecutable() {
  try {
    const defaultPath = chromium.executablePath()
    if (defaultPath && fs.existsSync(defaultPath)) return undefined // let Playwright use its default
  } catch {
    // fall through to cached executable search
  }

  const cacheDirs = [path.join(os.homedir(), 'Library', 'Caches', 'ms-playwright'), path.join(os.homedir(), '.cache', 'ms-playwright')]
  for (const cacheDir of cacheDirs) {
    if (!fs.existsSync(cacheDir)) continue
    const entries = fs
      .readdirSync(cacheDir)
      .filter(name => name.startsWith('chromium_headless_shell-') || name.startsWith('chromium-'))
      .sort()
      .reverse()
    for (const entry of entries) {
      const base = path.join(cacheDir, entry)
      const candidates = [
        path.join(base, 'chrome-headless-shell-mac-arm64', 'chrome-headless-shell'),
        path.join(base, 'chrome-headless-shell-mac-x64', 'chrome-headless-shell'),
        path.join(base, 'chrome-headless-shell-linux64', 'chrome-headless-shell'),
        path.join(base, 'chrome-linux', 'chrome'),
      ]
      const hit = candidates.find(candidate => fs.existsSync(candidate))
      if (hit) return hit
    }
  }
  return null
}

function runCodecept(args, cwd, envOverrides = {}) {
  return new Promise(resolve => {
    const env = { ...process.env }
    delete env.CI
    delete env.CODECEPT_UPDATE_SNAPSHOTS
    Object.assign(env, envOverrides)
    execFile(process.execPath, [runner, ...args], { cwd, env, timeout: 60000 }, (err, stdout, stderr) => {
      resolve({ code: err ? err.code || 1 : 0, stdout, stderr })
    })
  })
}

function startFixtureServer() {
  let state = { bg: '#1a73e8', clock: '12:00', title: 'Playwright Visual Snapshots' }

  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const isPricing = url.pathname === '/pricing'
    const bg = isPricing ? '#0f9d58' : state.bg
    const heading = isPricing ? 'Pricing Plans' : state.title
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
    res.end(`<!doctype html>
<html>
  <head>
    <style>
      body { margin: 0; font-family: Arial, sans-serif; background: ${bg}; color: #fff; padding: 20px; }
      .hero { width: 220px; height: 80px; background: #202124; padding: 12px; border-radius: 4px; }
      .clock { margin-top: 12px; font-size: 14px; color: #fbbc04; }
      .banner { margin-top: 8px; padding: 6px; background: #e37400; }
    </style>
  </head>
  <body>
    <div class="hero">
      <h1 class="title">${heading}</h1>
    </div>
    <div class="clock">${state.clock}</div>
    <div class="banner">Promo</div>
  </body>
</html>`)
  })

  return new Promise(resolve => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      resolve({
        url: `http://127.0.0.1:${port}`,
        setState(patch) {
          state = { ...state, ...patch }
        },
        close: () => new Promise(done => server.close(done)),
      })
    })
  })
}

describe('Snapshots Plugin with Playwright (BDD + Gherkin + Workers)', function () {
  this.timeout(90000)

  let executablePath
  let fixtureServer
  let tmpDir

  before(async () => {
    executablePath = findChromiumExecutable()
    if (executablePath === null) {
      throw new Error('Playwright Chromium executable not found. Run `npx playwright install chromium` first.')
    }
    fixtureServer = await startFixtureServer()
  })

  after(async () => {
    if (fixtureServer) await fixtureServer.close()
  })

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cjs-pw-visual-e2e-'))
    fixtureServer.setState({ bg: '#1a73e8', clock: '12:00', title: 'Playwright Visual Snapshots' })
  })

  afterEach(() => {
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  function writeConfig(dir, extra = {}) {
    const chromiumOpts = executablePath ? { executablePath } : {}
    const configObj = {
      tests: './tests/*_test.js',
      output: './output',
      helpers: {
        Playwright: {
          url: fixtureServer.url,
          browser: 'chromium',
          show: false,
          windowSize: '400x300',
          chromium: chromiumOpts,
        },
      },
      plugins: {
        snapshots: {
          enabled: true,
          timeout: 3000,
        },
      },
      ...extra,
    }
    fs.writeFileSync(path.join(dir, 'codecept.conf.js'), `export const config = ${JSON.stringify(configObj, null, 2)}\n`)
  }

  it('supports non-Gherkin BDD visual snapshots, masking, stylePath, webp, text snapshots, diffs, and -p snapshots:update', async () => {
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true })
    fs.writeFileSync(path.join(tmpDir, 'hide-banner.css'), '.banner { visibility: hidden !important; }\n')
    writeConfig(tmpDir)

    fs.writeFileSync(
      path.join(tmpDir, 'tests', 'visual_test.js'),
      `Feature('Visual Homepage')

Scenario('captures page, element, masked, styled, webp, and text snapshots', async ({ I }) => {
  I.amOnPage('/')
  I.matchScreenshot()
  I.matchScreenshot('landing.png', { mask: ['.clock'], maskColor: '#FF00FF', stylePath: './hide-banner.css' })
  I.matchScreenshot('landing.webp', { mask: ['.clock'] })
  I.matchElementScreenshot('.hero', 'hero.png')
  const title = await I.grabTextFrom('.title')
  I.matchSnapshot(title, 'title.txt')
})
`,
    )

    // 0. Under CI=true, missing baseline fails strictly without writing a golden file
    const ciMissing = await runCodecept(['run', '--config', 'codecept.conf.js'], tmpDir, { CI: 'true' })
    expect(ciMissing.code).to.equal(1)
    expect(ciMissing.stdout).to.include("A snapshot doesn't exist")
    const snapDir = path.join(tmpDir, 'tests', 'visual_test.js-snapshots')
    expect(fs.existsSync(snapDir)).to.equal(false)

    // 1. First local run without -p snapshots:update creates baseline and fails (Playwright default behavior)
    const first = await runCodecept(['run', '--config', 'codecept.conf.js'], tmpDir)
    expect(first.code).to.equal(1)
    expect(first.stdout).to.include("A snapshot doesn't exist")
    expect(fs.existsSync(snapDir)).to.equal(true)

    // 2. Run with -p snapshots:update generates all remaining baselines and passes
    const generate = await runCodecept(['run', '--config', 'codecept.conf.js', '-p', 'snapshots:update'], tmpDir)
    expect(generate.code, generate.stdout + generate.stderr).to.equal(0)

    const generatedFiles = fs.readdirSync(snapDir).sort()
    expect(generatedFiles).to.include(`visual-homepage-captures-page-element-masked-styled-webp-and-text-snapshots-1-chromium-${process.platform}.png`)
    expect(generatedFiles).to.include(`landing-chromium-${process.platform}.png`)
    expect(generatedFiles).to.include(`landing-chromium-${process.platform}.webp`)
    expect(generatedFiles).to.include(`hero-chromium-${process.platform}.png`)
    expect(generatedFiles).to.include(`title-chromium-${process.platform}.txt`)

    // 3. Second run passes with identical rendering
    const second = await runCodecept(['run', '--config', 'codecept.conf.js'], tmpDir)
    expect(second.code, second.stdout + second.stderr).to.equal(0)

    // 4. Changing masked .clock text still passes on masked snapshots
    fs.writeFileSync(
      path.join(tmpDir, 'tests', 'visual_test.js'),
      `Feature('Visual Homepage')

Scenario('masked clock ignores dynamic text changes', ({ I }) => {
  I.amOnPage('/')
  I.matchScreenshot('landing.png', { mask: ['.clock'], maskColor: '#FF00FF', stylePath: './hide-banner.css' })
})
`,
    )
    fixtureServer.setState({ clock: '99:99' })
    const maskedRun = await runCodecept(['run', '--config', 'codecept.conf.js'], tmpDir)
    expect(maskedRun.code, maskedRun.stdout + maskedRun.stderr).to.equal(0)

    // 5. Real visual regression fails with pixel diff count and writes -diff/-actual/-expected artifacts
    fixtureServer.setState({ bg: '#ea4335' })
    const diffRun = await runCodecept(['run', '--config', 'codecept.conf.js'], tmpDir)
    expect(diffRun.code).to.equal(1)
    expect(diffRun.stdout).to.include('Screenshot comparison failed')
    expect(diffRun.stdout).to.match(/pixels .* are different/)

    const diffDir = path.join(tmpDir, 'output', 'snapshots', 'visual-test-js')
    expect(fs.existsSync(path.join(diffDir, `landing-chromium-${process.platform}-diff.png`))).to.equal(true)
    expect(fs.existsSync(path.join(diffDir, `landing-chromium-${process.platform}-actual.png`))).to.equal(true)
    expect(fs.existsSync(path.join(diffDir, `landing-chromium-${process.platform}-expected.png`))).to.equal(true)

    // 6. Updating with -p snapshots:update=changed overwrites baseline so next regular run passes
    const updateRun = await runCodecept(['run', '--config', 'codecept.conf.js', '-p', 'snapshots:update=changed'], tmpDir)
    expect(updateRun.code, updateRun.stdout + updateRun.stderr).to.equal(0)

    const afterUpdate = await runCodecept(['run', '--config', 'codecept.conf.js'], tmpDir)
    expect(afterUpdate.code, afterUpdate.stdout + afterUpdate.stderr).to.equal(0)
  })

  it('supports Gherkin BDD .feature files with Scenario and Scenario Outline', async () => {
    fs.mkdirSync(path.join(tmpDir, 'features'), { recursive: true })
    fs.mkdirSync(path.join(tmpDir, 'step_definitions'), { recursive: true })

    writeConfig(tmpDir, {
      tests: undefined,
      gherkin: {
        features: './features/*.feature',
        steps: ['./step_definitions/steps.js'],
      },
    })

    fs.writeFileSync(
      path.join(tmpDir, 'features', 'visual.feature'),
      `Feature: Visual Regression BDD

  Scenario: Home page matches visual baselines
    Given I open "/"
    Then the page should match snapshot "gherkin-home.png"
    And the ".hero" element should match snapshot "gherkin-hero.png"
    And the ".title" text should match snapshot "gherkin-title.txt"

  Scenario Outline: Routes match unnamed baseline snapshots
    Given I open "<route>"
    Then the page should match its baseline snapshot

    Examples:
      | route    |
      | /        |
      | /pricing |
`,
    )

    fs.writeFileSync(
      path.join(tmpDir, 'step_definitions', 'steps.js'),
      `const { I } = inject()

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

Then('the {string} text should match snapshot {string}', async (locator, name) => {
  const text = await I.grabTextFrom(locator)
  I.matchSnapshot(text, name)
})
`,
    )

    // 1. Generate all Gherkin baselines with -p snapshots:update
    const gen = await runCodecept(['run', '--config', 'codecept.conf.js', '--features', '-p', 'snapshots:update'], tmpDir)
    expect(gen.code, gen.stdout + gen.stderr).to.equal(0)
    expect(gen.stdout).to.include('3 passed')

    const snapDir = path.join(tmpDir, 'features', 'visual.feature-snapshots')
    const files = fs.readdirSync(snapDir).sort()
    expect(files).to.include(`gherkin-home-chromium-${process.platform}.png`)
    expect(files).to.include(`gherkin-hero-chromium-${process.platform}.png`)
    expect(files).to.include(`gherkin-title-chromium-${process.platform}.txt`)
    expect(files.filter(f => f.includes('example-1-1-chromium-'))).to.have.lengthOf(1)
    expect(files.filter(f => f.includes('example-2-1-chromium-'))).to.have.lengthOf(1)

    // 2. Subsequent normal run passes (even when masked .clock changes)
    fixtureServer.setState({ clock: '23:59' })
    const pass = await runCodecept(['run', '--config', 'codecept.conf.js', '--features'], tmpDir)
    expect(pass.code, pass.stdout + pass.stderr).to.equal(0)
    expect(pass.stdout).to.include('3 passed')

    // 3. Visual regression fails the Gherkin scenario and writes diff artifact
    fixtureServer.setState({ bg: '#9c27b0' })
    const fail = await runCodecept(['run', '--config', 'codecept.conf.js', '--features'], tmpDir)
    expect(fail.code).to.equal(1)
    expect(fail.stdout).to.include('Screenshot comparison failed')
  })

  it('propagates -p snapshots:update to run-workers and supports zero-config CLI activation', async () => {
    fs.mkdirSync(path.join(tmpDir, 'tests'), { recursive: true })
    // Omit plugins.snapshots from config to verify zero-config activation via -p snapshots:update
    writeConfig(tmpDir, { plugins: {} })

    fs.writeFileSync(
      path.join(tmpDir, 'tests', 'home_test.js'),
      `Feature('Worker Home')
Scenario('matches home snapshot', ({ I }) => {
  I.amOnPage('/')
  I.matchScreenshot('worker-home.png', { mask: ['.clock'] })
})
`,
    )
    fs.writeFileSync(
      path.join(tmpDir, 'tests', 'pricing_test.js'),
      `Feature('Worker Pricing')
Scenario('matches pricing snapshot', ({ I }) => {
  I.amOnPage('/pricing')
  I.matchScreenshot('worker-pricing.png', { mask: ['.clock'] })
})
`,
    )

    const gen = await runCodecept(['run-workers', '2', '--config', 'codecept.conf.js', '-p', 'snapshots:update'], tmpDir)
    expect(gen.code, gen.stdout + gen.stderr).to.equal(0)
    expect(gen.stdout).to.include('2 passed')

    const verify = await runCodecept(['run-workers', '2', '--config', 'codecept.conf.js', '-p', 'snapshots'], tmpDir)
    expect(verify.code, verify.stdout + verify.stderr).to.equal(0)
    expect(verify.stdout).to.include('2 passed')
  })
})
