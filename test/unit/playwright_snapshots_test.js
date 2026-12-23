import fs from 'fs'
import os from 'os'
import path from 'path'
import { expect } from 'chai'
import store from '../../lib/store.js'
import {
  createSnapshotTracker,
  determineFileExtension,
  matchPlaywrightDataSnapshot,
  matchPlaywrightScreenshot,
  parseSnapshotArgs,
  resolveSnapshotPaths,
  resolveUpdateSnapshotsMode,
} from '../../lib/helper/extras/playwrightSnapshots.js'

describe('Playwright native snapshots', () => {
  describe('parseSnapshotArgs', () => {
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
  })

  describe('determineFileExtension', () => {
    it('detects txt, png, jpg, webp, and dat buffers', () => {
      expect(determineFileExtension('hello')).to.equal('txt')
      expect(determineFileExtension(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0]))).to.equal('png')
      expect(determineFileExtension(Buffer.from([255, 216, 255, 224]))).to.equal('jpg')
      expect(determineFileExtension(Buffer.from('RIFF1234WEBP'))).to.equal('webp')
      expect(determineFileExtension(Buffer.from([1, 2, 3, 4]))).to.equal('dat')
    })
  })

  describe('resolveUpdateSnapshotsMode', () => {
    let prevCI
    let prevEnv
    let prevStore

    beforeEach(() => {
      prevCI = process.env.CI
      prevEnv = process.env.CODECEPT_UPDATE_SNAPSHOTS
      prevStore = store.updateSnapshots
      delete process.env.CI
      delete process.env.CODECEPT_UPDATE_SNAPSHOTS
      store.updateSnapshots = undefined
    })

    afterEach(() => {
      if (prevCI === undefined) delete process.env.CI
      else process.env.CI = prevCI
      if (prevEnv === undefined) delete process.env.CODECEPT_UPDATE_SNAPSHOTS
      else process.env.CODECEPT_UPDATE_SNAPSHOTS = prevEnv
      store.updateSnapshots = prevStore
    })

    it('defaults to "default" locally and "none" in CI', () => {
      expect(resolveUpdateSnapshotsMode()).to.equal('default')
      process.env.CI = 'true'
      expect(resolveUpdateSnapshotsMode()).to.equal('none')
    })

    it('enforces precedence: option > cli/store > env > config > default', () => {
      process.env.CODECEPT_UPDATE_SNAPSHOTS = 'missing'
      expect(resolveUpdateSnapshotsMode({ configValue: 'none' })).to.equal('missing')

      store.updateSnapshots = true
      expect(resolveUpdateSnapshotsMode({ configValue: 'none' })).to.equal('all')

      expect(resolveUpdateSnapshotsMode({ optionValue: 'changed', configValue: 'none' })).to.equal('changed')
    })

    it('rejects unknown updateSnapshots modes', () => {
      expect(() => resolveUpdateSnapshotsMode({ optionValue: 'bogus' })).to.throw(/Invalid updateSnapshots mode/)
    })
  })

  describe('createSnapshotTracker', () => {
    it('increments unnamed indexes per test, resets across test retries, and deduplicates step retries', () => {
      const tracker = createSnapshotTracker()
      const step1 = { name: 'matchScreenshot' }
      const step2 = { name: 'matchScreenshot' }

      expect(tracker.nextIndex(step1)).to.equal(1)
      // Same step retried by retryFailedStep reuses index 1
      expect(tracker.nextIndex(step1)).to.equal(1)
      // Next distinct step gets index 2
      expect(tracker.nextIndex(step2)).to.equal(2)

      // Mocha test retry resets counter
      tracker.reset()
      expect(tracker.nextIndex({ name: 'matchScreenshot' })).to.equal(1)
    })
  })

  describe('resolveSnapshotPaths', () => {
    const codeceptDir = '/project'
    const outputDir = '/project/output'

    it('resolves Playwright-style colocated paths for non-Gherkin BDD tests', () => {
      const tracker = createSnapshotTracker()
      const test = {
        file: '/project/tests/home_test.js',
        title: 'renders hero banner',
        parent: { title: 'Homepage' },
      }

      const unnamed = resolveSnapshotPaths({
        defaultExtension: '.png',
        test,
        browser: 'chromium',
        codeceptDir,
        outputDir,
        tracker,
      })
      expect(unnamed.absoluteSnapshotPath).to.equal(path.join('/project/tests/home_test.js-snapshots', `homepage-renders-hero-banner-1-chromium-${process.platform}.png`))

      const named = resolveSnapshotPaths({
        name: ['sections', 'hero.webp'],
        defaultExtension: '.png',
        test,
        browser: 'webkit',
        codeceptDir,
        outputDir,
        tracker,
      })
      expect(named.absoluteSnapshotPath).to.equal(path.join('/project/tests/home_test.js-snapshots', 'sections', `hero-webkit-${process.platform}.webp`))

      const extensionless = resolveSnapshotPaths({
        name: 'landing',
        defaultExtension: '.png',
        test,
        browser: 'firefox',
        codeceptDir,
        outputDir,
        tracker,
      })
      expect(extensionless.absoluteSnapshotPath).to.equal(path.join('/project/tests/home_test.js-snapshots', `landing-firefox-${process.platform}.png`))
    })

    it('resolves distinct paths for Gherkin .feature Scenarios and Scenario Outline examples', () => {
      const testRow1 = {
        file: '/project/features/visual.feature',
        title: 'Responsive page {"path":"/"}',
        parent: { title: 'Visual Regression' },
        example: { index: 1, name: 'Responsive page' },
      }
      const testRow2 = {
        file: '/project/features/visual.feature',
        title: 'Responsive page {"path":"?"}',
        parent: { title: 'Visual Regression' },
        example: { index: 2, name: 'Responsive page' },
      }

      const p1 = resolveSnapshotPaths({
        defaultExtension: '.png',
        test: testRow1,
        browser: 'chromium',
        codeceptDir,
        outputDir,
        tracker: createSnapshotTracker(),
      })
      const p2 = resolveSnapshotPaths({
        defaultExtension: '.png',
        test: testRow2,
        browser: 'chromium',
        codeceptDir,
        outputDir,
        tracker: createSnapshotTracker(),
      })

      expect(path.dirname(p1.absoluteSnapshotPath)).to.equal('/project/features/visual.feature-snapshots')
      expect(p1.absoluteSnapshotPath).to.not.equal(p2.absoluteSnapshotPath)
      expect(p1.absoluteSnapshotPath).to.include('example-1-1-chromium-')
      expect(p2.absoluteSnapshotPath).to.include('example-2-1-chromium-')
    })

    it('hashes very long test titles (e.g. Data tables) to avoid collisions', () => {
      const longPrefix = 'A'.repeat(110)
      const p1 = resolveSnapshotPaths({
        defaultExtension: '.png',
        test: { file: '/project/tests/data_test.js', title: `${longPrefix} row-1`, parent: { title: 'Table' } },
        browser: 'chromium',
        codeceptDir,
        outputDir,
        tracker: createSnapshotTracker(),
      })
      const p2 = resolveSnapshotPaths({
        defaultExtension: '.png',
        test: { file: '/project/tests/data_test.js', title: `${longPrefix} row-2`, parent: { title: 'Table' } },
        browser: 'chromium',
        codeceptDir,
        outputDir,
        tracker: createSnapshotTracker(),
      })
      expect(p1.absoluteSnapshotPath).to.not.equal(p2.absoluteSnapshotPath)
    })

    it('supports centralized snapshots.dir, custom pathTemplate, and strips path traversal segments', () => {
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

  describe('matchPlaywrightDataSnapshot & option validation', () => {
    let tmpDir

    beforeEach(() => {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cjs-pw-snap-unit-'))
    })

    afterEach(() => {
      fs.rmSync(tmpDir, { recursive: true, force: true })
    })

    it('creates, matches, diffs, attaches artifacts, and updates text snapshots across all modes', async () => {
      const testFile = path.join(tmpDir, 'sample_test.js')
      const outputDir = path.join(tmpDir, 'output')
      const test = { file: testFile, title: 'checks text', parent: { title: 'Text' }, artifacts: {} }

      // Mode 'none': fails without creating baseline
      let missingErr
      try {
        await matchPlaywrightDataSnapshot({
          actual: 'Hello World',
          nameOrOptions: 'greeting.txt',
          optOptions: { updateSnapshots: 'none' },
          test,
          codeceptDir: tmpDir,
          outputDir,
        })
      } catch (err) {
        missingErr = err
      }
      expect(missingErr?.message).to.include("A snapshot doesn't exist")

      // Mode 'default': writes baseline and fails first run (Playwright semantics)
      let firstRunErr
      try {
        await matchPlaywrightDataSnapshot({
          actual: 'Hello World',
          nameOrOptions: 'greeting.txt',
          optOptions: { updateSnapshots: 'default' },
          test,
          codeceptDir: tmpDir,
          outputDir,
        })
      } catch (err) {
        firstRunErr = err
      }
      expect(firstRunErr?.message).to.include('writing actual.')

      const expectedFile = path.join(tmpDir, 'sample_test.js-snapshots', `greeting-chromium-${process.platform}.txt`)
      expect(fs.existsSync(expectedFile)).to.equal(true)
      expect(fs.readFileSync(expectedFile, 'utf8')).to.equal('Hello World')

      // Second run with matching value passes
      await matchPlaywrightDataSnapshot({
        actual: 'Hello World',
        nameOrOptions: 'greeting.txt',
        optOptions: { updateSnapshots: 'default' },
        test,
        codeceptDir: tmpDir,
        outputDir,
      })

      // Mismatch fails and writes expected + actual artifacts
      let diffErr
      try {
        await matchPlaywrightDataSnapshot({
          actual: 'Goodbye World',
          nameOrOptions: 'greeting.txt',
          optOptions: { updateSnapshots: 'default' },
          test,
          codeceptDir: tmpDir,
          outputDir,
        })
      } catch (err) {
        diffErr = err
      }
      expect(diffErr?.message).to.include('Snapshot comparison failed')
      expect(Object.keys(test.artifacts).some(k => k.endsWith('_actual'))).to.equal(true)
      expect(Object.keys(test.artifacts).some(k => k.endsWith('_expected'))).to.equal(true)

      // Mode 'changed' updates baseline and passes
      await matchPlaywrightDataSnapshot({
        actual: 'Goodbye World',
        nameOrOptions: 'greeting.txt',
        optOptions: { updateSnapshots: 'changed' },
        test,
        codeceptDir: tmpDir,
        outputDir,
      })
      expect(fs.readFileSync(expectedFile, 'utf8')).to.equal('Goodbye World')
    })

    it('validates screenshot options and extensions', async () => {
      const fakePage = { isClosed: () => false }
      const test = { file: path.join(tmpDir, 'bad_test.js'), title: 't', parent: { title: 'S' } }

      let extErr
      try {
        await matchPlaywrightScreenshot({
          page: fakePage,
          nameOrOptions: 'bad.gif',
          test,
          codeceptDir: tmpDir,
          outputDir: path.join(tmpDir, 'output'),
        })
      } catch (err) {
        extErr = err
      }
      expect(extErr?.message).to.include("must have a '.png' or '.webp' extension")

      let ratioErr
      try {
        await matchPlaywrightScreenshot({
          page: fakePage,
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

      let closedErr
      try {
        await matchPlaywrightScreenshot({
          page: { isClosed: () => true },
          nameOrOptions: 'ok.png',
          test,
          codeceptDir: tmpDir,
          outputDir: path.join(tmpDir, 'output'),
        })
      } catch (err) {
        closedErr = err
      }
      expect(closedErr?.message).to.include('page is not open')
    })
  })
})
