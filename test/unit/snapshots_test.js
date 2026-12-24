import fs from 'fs'
import os from 'os'
import path from 'path'
import { expect } from 'chai'
import Container from '../../lib/container.js'
import snapshotsPlugin, { SnapshotsHelper } from '../../lib/plugin/snapshots.js'
import {
  compareData,
  comparePngBuffers,
  createSnapshotTracker,
  decodePng,
  determineFileExtension,
  encodePng,
  matchDataSnapshot,
  matchVisualSnapshot,
  parseSnapshotArgs,
  resolveSnapshotPaths,
  resolveUpdateSnapshotsMode,
} from '../../lib/snapshot/index.js'

function makeSolidPng(width, height, [r, g, b, a = 255]) {
  const rgba = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const idx = i * 4
    rgba[idx] = r
    rgba[idx + 1] = g
    rgba[idx + 2] = b
    rgba[idx + 3] = a
  }
  return encodePng(width, height, rgba)
}

function makePatchedPng(width, height, baseColor, patchColor, patchPixels) {
  const rgba = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const [r, g, b, a = 255] = i < patchPixels ? patchColor : baseColor
    const idx = i * 4
    rgba[idx] = r
    rgba[idx + 1] = g
    rgba[idx + 2] = b
    rgba[idx + 3] = a
  }
  return encodePng(width, height, rgba)
}

describe('Snapshot module & plugin', () => {
  describe('paths & args', () => {
    it('parses unnamed, string, array, and options signatures', () => {
      expect(parseSnapshotArgs()).to.deep.equal({ name: undefined, options: {} })
      expect(parseSnapshotArgs('landing.png')).to.deep.equal({ name: 'landing.png', options: {} })
      expect(parseSnapshotArgs('landing.png', { fullPage: true })).to.deep.equal({ name: 'landing.png', options: { fullPage: true } })
      expect(parseSnapshotArgs(['pages', 'landing.webp'], { threshold: 0.1 })).to.deep.equal({
        name: ['pages', 'landing.webp'],
        options: { threshold: 0.1 },
      })
      expect(parseSnapshotArgs({ name: 'hero.png', maxDiffPixels: 50 })).to.deep.equal({
        name: 'hero.png',
        options: { maxDiffPixels: 50 },
      })
      expect(parseSnapshotArgs({ fullPage: true })).to.deep.equal({
        name: undefined,
        options: { fullPage: true },
      })
    })

    it('detects txt, png, jpg, webp, and dat buffers', () => {
      expect(determineFileExtension('hello')).to.equal('txt')
      expect(determineFileExtension(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]))).to.equal('png')
      expect(determineFileExtension(Buffer.from([255, 216, 255, 224]))).to.equal('jpg')
      expect(determineFileExtension(Buffer.from('RIFF1234WEBP'))).to.equal('webp')
      expect(determineFileExtension(Buffer.from([1, 2, 3, 4]))).to.equal('dat')
    })

    it('enforces updateSnapshots precedence: option > cli > env > config > default (CI=none)', () => {
      const prevCI = process.env.CI
      const prevEnv = process.env.CODECEPT_UPDATE_SNAPSHOTS
      try {
        delete process.env.CI
        delete process.env.CODECEPT_UPDATE_SNAPSHOTS

        expect(resolveUpdateSnapshotsMode()).to.equal('default')
        process.env.CI = 'true'
        expect(resolveUpdateSnapshotsMode()).to.equal('none')

        process.env.CODECEPT_UPDATE_SNAPSHOTS = 'missing'
        expect(resolveUpdateSnapshotsMode({ configValue: 'none' })).to.equal('missing')

        expect(resolveUpdateSnapshotsMode({ cliValue: true, configValue: 'none' })).to.equal('all')
        expect(resolveUpdateSnapshotsMode({ cliValue: 'changed', configValue: 'none' })).to.equal('changed')
        expect(resolveUpdateSnapshotsMode({ optionValue: 'none', cliValue: 'all' })).to.equal('none')
        expect(() => resolveUpdateSnapshotsMode({ optionValue: 'bogus' })).to.throw(/Invalid updateSnapshots mode/)
      } finally {
        if (prevCI === undefined) delete process.env.CI
        else process.env.CI = prevCI
        if (prevEnv === undefined) delete process.env.CODECEPT_UPDATE_SNAPSHOTS
        else process.env.CODECEPT_UPDATE_SNAPSHOTS = prevEnv
      }
    })

    it('increments unnamed indexes per test, resets across test retries, and deduplicates step retries', () => {
      const tracker = createSnapshotTracker()
      const step1 = { name: 'matchScreenshot' }
      const step2 = { name: 'matchScreenshot' }

      expect(tracker.nextIndex(step1)).to.equal(1)
      expect(tracker.nextIndex(step1)).to.equal(1)
      expect(tracker.nextIndex(step2)).to.equal(2)

      tracker.reset()
      expect(tracker.nextIndex({ name: 'matchScreenshot' })).to.equal(1)
    })

    it('resolves Playwright-style colocated paths for non-Gherkin BDD and Gherkin Scenario Outlines', () => {
      const codeceptDir = '/project'
      const outputDir = '/project/output'

      const bddTest = { file: '/project/tests/home_test.js', title: 'renders hero', parent: { title: 'Homepage' } }
      const unnamed = resolveSnapshotPaths({ defaultExtension: '.png', test: bddTest, browser: 'chromium', codeceptDir, outputDir, tracker: createSnapshotTracker() })
      expect(unnamed.absoluteSnapshotPath).to.equal(path.join('/project/tests/home_test.js-snapshots', `homepage-renders-hero-1-chromium-${process.platform}.png`))

      const nested = resolveSnapshotPaths({ name: ['sections', 'hero.webp'], defaultExtension: '.png', test: bddTest, browser: 'webkit', codeceptDir, outputDir })
      expect(nested.absoluteSnapshotPath).to.equal(path.join('/project/tests/home_test.js-snapshots', 'sections', `hero-webkit-${process.platform}.webp`))

      // Gherkin Scenario Outline rows whose values sanitize identically ("/" vs "?") stay distinct
      const row1 = { file: '/project/features/visual.feature', title: 'Page {"path":"/"}', parent: { title: 'Visual' }, example: { index: 1, name: 'Page' } }
      const row2 = { file: '/project/features/visual.feature', title: 'Page {"path":"?"}', parent: { title: 'Visual' }, example: { index: 2, name: 'Page' } }
      const p1 = resolveSnapshotPaths({ defaultExtension: '.png', test: row1, browser: 'chromium', codeceptDir, outputDir, tracker: createSnapshotTracker() })
      const p2 = resolveSnapshotPaths({ defaultExtension: '.png', test: row2, browser: 'chromium', codeceptDir, outputDir, tracker: createSnapshotTracker() })

      expect(path.dirname(p1.absoluteSnapshotPath)).to.equal('/project/features/visual.feature-snapshots')
      expect(p1.absoluteSnapshotPath).to.not.equal(p2.absoluteSnapshotPath)
      expect(p1.absoluteSnapshotPath).to.include('example-1-1-chromium-')
      expect(p2.absoluteSnapshotPath).to.include('example-2-1-chromium-')
    })

    it('hashes long titles, supports dir & pathTemplate, and strips path traversal segments', () => {
      const codeceptDir = '/project'
      const outputDir = '/project/output'
      const longPrefix = 'A'.repeat(110)

      const d1 = resolveSnapshotPaths({
        defaultExtension: '.png',
        test: { file: '/project/tests/data_test.js', title: `${longPrefix} row-1`, parent: { title: 'Table' } },
        browser: 'chromium',
        codeceptDir,
        outputDir,
        tracker: createSnapshotTracker(),
      })
      const d2 = resolveSnapshotPaths({
        defaultExtension: '.png',
        test: { file: '/project/tests/data_test.js', title: `${longPrefix} row-2`, parent: { title: 'Table' } },
        browser: 'chromium',
        codeceptDir,
        outputDir,
        tracker: createSnapshotTracker(),
      })
      expect(d1.absoluteSnapshotPath).to.not.equal(d2.absoluteSnapshotPath)

      const test = { file: '/project/features/nav.feature', title: 'top bar', parent: { title: 'Nav' } }
      const centralized = resolveSnapshotPaths({
        name: '../../evil/header.png',
        defaultExtension: '.png',
        test,
        browser: 'chromium',
        snapshotConfig: { dir: './baselines', projectName: 'desktop-chrome' },
        codeceptDir,
        outputDir,
      })
      expect(centralized.absoluteSnapshotPath).to.equal(path.join('/project/baselines/nav.feature-snapshots/evil', `header-desktop-chrome-${process.platform}.png`))

      const templated = resolveSnapshotPaths({
        name: 'hero.png',
        defaultExtension: '.png',
        test,
        browser: 'chromium',
        snapshotConfig: {
          dir: './__golden__',
          pathTemplate: '{snapshotDir}/{testFileDir}/{testFileName}/{arg}{-projectName}{ext}',
        },
        codeceptDir,
        outputDir,
      })
      expect(templated.absoluteSnapshotPath).to.equal('/project/__golden__/features/nav.feature/hero-chromium.png')
    })
  })

  describe('pure-Node built-in PNG & data comparators', () => {
    it('encodes and decodes PNG buffers cleanly and detects pixel diffs, tolerances, and size mismatches', () => {
      const blue = makeSolidPng(10, 10, [0, 100, 220, 255])
      const decoded = decodePng(blue)
      expect(decoded.width).to.equal(10)
      expect(decoded.height).to.equal(10)
      expect(decoded.data[0]).to.equal(0)
      expect(decoded.data[1]).to.equal(100)
      expect(decoded.data[2]).to.equal(220)

      // Identical images match
      expect(comparePngBuffers(blue, blue)).to.equal(null)

      // 5 differing pixels
      const patched = makePatchedPng(10, 10, [0, 100, 220, 255], [255, 0, 0, 255], 5)
      const mismatch = comparePngBuffers(patched, blue, { threshold: 0.1 })
      expect(mismatch).to.not.equal(null)
      expect(mismatch.errorMessage).to.include('5 pixels (ratio 0.05 of all image pixels) are different.')
      expect(Buffer.isBuffer(mismatch.diff)).to.equal(true)

      // Verify diff PNG highlights changed pixels in red
      const diffDecoded = decodePng(mismatch.diff)
      expect(diffDecoded.width).to.equal(10)
      expect(diffDecoded.data[0]).to.equal(255)
      expect(diffDecoded.data[1]).to.equal(0)
      expect(diffDecoded.data[2]).to.equal(0)

      // Tolerances pass when within maxDiffPixels / maxDiffPixelRatio
      expect(comparePngBuffers(patched, blue, { maxDiffPixels: 5 })).to.equal(null)
      expect(comparePngBuffers(patched, blue, { maxDiffPixelRatio: 0.05 })).to.equal(null)
      expect(comparePngBuffers(patched, blue, { maxDiffPixels: 4 })).to.not.equal(null)

      // Dimension mismatch reports exact sizes
      const wider = makeSolidPng(12, 10, [0, 100, 220, 255])
      const sizeMismatch = comparePngBuffers(wider, blue)
      expect(sizeMismatch.errorMessage).to.equal('Expected an image 10px by 10px, received 12px by 10px.')
    })

    it('falls back cleanly to built-in text and binary comparators when preferPlaywright is false', async () => {
      expect(await compareData('hello', Buffer.from('hello'), 'text/plain', {}, { preferPlaywright: false })).to.equal(null)
      const textDiff = await compareData('hello\nworld', Buffer.from('hello\nthere'), 'text/plain', {}, { preferPlaywright: false })
      expect(textDiff.errorMessage).to.include('- there')
      expect(textDiff.errorMessage).to.include('+ world')

      expect(await compareData(Buffer.from([1, 2, 3]), Buffer.from([1, 2, 3]), 'application/octet-stream', {}, { preferPlaywright: false })).to.equal(null)
      const binDiff = await compareData(Buffer.from([1, 2]), Buffer.from([1, 2, 3]), 'application/octet-stream', {}, { preferPlaywright: false })
      expect(binDiff.errorMessage).to.include('Expected 3 bytes, received 2 bytes.')
    })
  })

  describe('non-Playwright multi-helper visual backends', () => {
    let tmpDir

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cjs-snap-generic-'))
    })

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    })

    it('runs stability polling, masking, diff generation, and baseline updates on Puppeteer-style helpers', async () => {
      const frameUnstable = makeSolidPng(8, 8, [10, 10, 10, 255])
      const frameStable = makeSolidPng(8, 8, [0, 120, 240, 255])
      const frameChanged = makeSolidPng(8, 8, [240, 20, 20, 255])
      let shotCount = 0
      let evalCalls = 0
      let currentFrames = [frameUnstable, frameStable, frameStable]

      class Puppeteer {
        constructor() {
          this.options = { browser: 'chrome', timeout: 2000 }
          this.page = {
            isClosed: () => false,
            evaluate: async () => {
              evalCalls += 1
            },
            screenshot: async () => {
              const frame = currentFrames[Math.min(shotCount, currentFrames.length - 1)]
              shotCount += 1
              return frame
            },
          }
        }
        async _locate() {
          return [{ screenshot: async () => frameStable }]
        }
      }

      const helper = new Puppeteer()
      const test = { file: path.join(tmpDir, 'pup_test.js'), title: 'renders', parent: { title: 'Pup' }, artifacts: {} }
      const outputDir = path.join(tmpDir, 'output')

      // 1. Update mode generates stable baseline after skipping unstable first frame
      await matchVisualSnapshot({
        helper,
        nameOrOptions: 'pup.png',
        optOptions: { mask: ['.clock'] },
        test,
        cliUpdateSnapshots: true,
        codeceptDir: tmpDir,
        outputDir,
      })
      expect(shotCount).to.equal(3) // unstable -> stable -> stable (confirmed!)
      expect(evalCalls).to.equal(2) // inject prep + cleanup in finally

      const baselineFile = path.join(tmpDir, 'pup_test.js-snapshots', `pup-chrome-${process.platform}.png`)
      expect(fs.readFileSync(baselineFile).equals(frameStable)).to.equal(true)

      // 2. Subsequent matching run passes immediately on first frame
      shotCount = 0
      currentFrames = [frameStable]
      await matchVisualSnapshot({ helper, nameOrOptions: 'pup.png', test, codeceptDir: tmpDir, outputDir })
      expect(shotCount).to.equal(1)

      // 3. Visual regression fails with pixel diff + writes diff PNG artifact
      shotCount = 0
      currentFrames = [frameChanged, frameChanged]
      let diffErr
      try {
        await matchVisualSnapshot({ helper, nameOrOptions: 'pup.png', test, codeceptDir: tmpDir, outputDir })
      } catch (err) {
        diffErr = err
      }
      expect(diffErr?.message).to.include('Screenshot comparison failed')
      expect(diffErr?.message).to.include('64 pixels (ratio 1.00 of all image pixels) are different.')
      expect(Object.keys(test.artifacts).some(k => k.endsWith('_diff'))).to.equal(true)

      // 4. Element screenshot works via Puppeteer _locate
      await matchVisualSnapshot({
        helper,
        locator: '.card',
        nameOrOptions: 'pup-card.png',
        test,
        cliUpdateSnapshots: 'missing',
        codeceptDir: tmpDir,
        outputDir,
      })
      expect(fs.existsSync(path.join(tmpDir, 'pup_test.js-snapshots', `pup-card-chrome-${process.platform}.png`))).to.equal(true)
    })

    it('supports CDPBrowser-style helpers via Page.captureScreenshot and rejects screenshot-incapable helpers', async () => {
      const png = makeSolidPng(6, 6, [40, 180, 90, 255])

      class Lightpanda {
        constructor() {
          this.capabilities = { screenshot: true }
          this.options = { timeout: 1000 }
          this.sessionId = 'sess-1'
          this.cdp = {
            send: async method => {
              if (method === 'Page.captureScreenshot') return { data: png.toString('base64') }
              return {}
            },
          }
        }
        _candidates(loc) {
          return [loc]
        }
        async _run() {
          return { found: true, result: { x: 0, y: 0, width: 6, height: 6 } }
        }
      }

      const cdpHelper = new Lightpanda()
      const test = { file: path.join(tmpDir, 'cdp_test.js'), title: 'cdp', parent: { title: 'CDP' }, artifacts: {} }
      const outputDir = path.join(tmpDir, 'output')

      await matchVisualSnapshot({ helper: cdpHelper, nameOrOptions: 'cdp-page.png', test, cliUpdateSnapshots: true, codeceptDir: tmpDir, outputDir })
      await matchVisualSnapshot({ helper: cdpHelper, locator: '.box', nameOrOptions: 'cdp-box.png', test, cliUpdateSnapshots: true, codeceptDir: tmpDir, outputDir })
      expect(fs.existsSync(path.join(tmpDir, 'cdp_test.js-snapshots', `cdp-page-lightpanda-${process.platform}.png`))).to.equal(true)
      expect(fs.existsSync(path.join(tmpDir, 'cdp_test.js-snapshots', `cdp-box-lightpanda-${process.platform}.png`))).to.equal(true)

      // Helper with capabilities.screenshot === false fails clearly
      cdpHelper.capabilities.screenshot = false
      let capErr
      try {
        await matchVisualSnapshot({ helper: cdpHelper, nameOrOptions: 'cdp-page.png', test, codeceptDir: tmpDir, outputDir })
      } catch (err) {
        capErr = err
      }
      expect(capErr?.message).to.include('does not support screenshots')
    })

    it('supports WebDriver / custom helpers via saveScreenshot & saveElementScreenshot fallback', async () => {
      const png = makeSolidPng(5, 5, [120, 60, 200, 255])

      class WebDriver {
        constructor() {
          this.options = { browser: 'firefox', timeout: 1000 }
        }
        async saveScreenshot(filePath) {
          fs.writeFileSync(filePath, png)
        }
        async saveElementScreenshot(locator, filePath) {
          fs.writeFileSync(filePath, png)
        }
      }

      const wdHelper = new WebDriver()
      const test = { file: path.join(tmpDir, 'wd_test.js'), title: 'wd', parent: { title: 'WD' }, artifacts: {} }
      const outputDir = path.join(tmpDir, 'output')

      await matchVisualSnapshot({ helper: wdHelper, nameOrOptions: 'wd-page.png', test, cliUpdateSnapshots: true, codeceptDir: tmpDir, outputDir })
      await matchVisualSnapshot({ helper: wdHelper, locator: '#btn', nameOrOptions: 'wd-btn.png', test, cliUpdateSnapshots: true, codeceptDir: tmpDir, outputDir })
      await matchVisualSnapshot({ helper: wdHelper, nameOrOptions: 'wd-page.png', test, codeceptDir: tmpDir, outputDir })
      expect(fs.existsSync(path.join(tmpDir, 'wd_test.js-snapshots', `wd-page-firefox-${process.platform}.png`))).to.equal(true)
    })
  })

  describe('data snapshots & plugin registration', () => {
    let tmpDir

    beforeEach(async () => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cjs-snap-plugin-'))
      await Container.clear()
    })

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    })

    it('registers SnapshotsHelper on Container.helpers() and parses -p snapshots:update CLI args', async () => {
      const helper = snapshotsPlugin({
        enabled: true,
        threshold: 0.25,
        _args: ['update=changed', 'maxDiffPixels=12'],
      })

      expect(helper).to.be.instanceOf(SnapshotsHelper)
      expect(Container.helpers().Snapshots).to.equal(helper)
      expect(helper._cliUpdateSnapshots).to.equal('changed')
      expect(helper._snapshotConfig.maxDiffPixels).to.equal(12)

      // Data snapshots work via the plugin helper even with no browser helper registered
      const test = { file: path.join(tmpDir, 'api_test.js'), title: 'json payload', parent: { title: 'API' }, artifacts: {} }
      helper._before(test)
      await matchDataSnapshot({
        actual: '{"ok":true}',
        nameOrOptions: 'resp.json',
        test,
        cliUpdateSnapshots: 'missing',
        codeceptDir: tmpDir,
        outputDir: path.join(tmpDir, 'output'),
      })
      const snapFile = path.join(tmpDir, 'api_test.js-snapshots', `resp-default-${process.platform}.json`)
      expect(fs.readFileSync(snapFile, 'utf8')).to.equal('{"ok":true}')
    })

    it('validates screenshot options and extensions cleanly', async () => {
      const fakePlaywright = {
        constructor: { name: 'Playwright' },
        options: { browser: 'chromium' },
        page: { isClosed: () => false, _expectScreenshot: async () => ({}) },
      }
      const test = { file: path.join(tmpDir, 'bad_test.js'), title: 't', parent: { title: 'S' } }

      let extErr
      try {
        await matchVisualSnapshot({ helper: fakePlaywright, nameOrOptions: 'bad.gif', test, codeceptDir: tmpDir, outputDir: path.join(tmpDir, 'output') })
      } catch (err) {
        extErr = err
      }
      expect(extErr?.message).to.include("must have a '.png' or '.webp' extension")

      let ratioErr
      try {
        await matchVisualSnapshot({
          helper: fakePlaywright,
          nameOrOptions: 'ok.png',
          optOptions: { maxDiffPixelRatio: 2 },
          test,
          codeceptDir: tmpDir,
          outputDir: path.join(tmpDir, 'output'),
        })
      } catch (err) {
        ratioErr = err
      }
      expect(ratioErr?.message).to.include('maxDiffPixelRatio')

      let noHelperErr
      try {
        await matchVisualSnapshot({ helper: null, nameOrOptions: 'ok.png', test, codeceptDir: tmpDir, outputDir: path.join(tmpDir, 'output') })
      } catch (err) {
        noHelperErr = err
      }
      expect(noHelperErr?.message).to.include('no active browser helper found')
    })
  })
})
