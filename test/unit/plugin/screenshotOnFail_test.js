import fs from 'fs'
import os from 'os'
import path from 'path'
import { expect } from 'chai'
import sinon from 'sinon'
import screenshotOnFail from '../../../lib/plugin/screenshotOnFail.js'
import container from '../../../lib/container.js'
import event from '../../../lib/event.js'
import recorder from '../../../lib/recorder.js'
import store from '../../../lib/store.js'
import { createTest } from '../../../lib/mocha/test.js'
import { deserializeSuite } from '../../../lib/mocha/suite.js'

let screenshotSaved

describe('screenshotOnFail', () => {
  beforeEach(() => {
    recorder.reset()
    screenshotSaved = sinon.spy()
    container.clear({
      WebDriver: {
        options: {},
        saveScreenshot: screenshotSaved,
      },
    })
  })

  afterEach(() => {
    event.dispatcher.removeAllListeners(event.test.failed)
  })

  it('should remove the . at the end of test title', async () => {
    screenshotOnFail({})
    event.dispatcher.emit(event.test.failed, createTest('test title.'))
    await recorder.promise()
    expect(screenshotSaved.called).is.ok
    expect('test_title.failed.png').is.equal(screenshotSaved.getCall(0).args[0])
  })

  it('should exclude the data driven in failed screenshot file name', async () => {
    screenshotOnFail({})
    event.dispatcher.emit(event.test.failed, createTest('Scenario with data driven | {"login":"admin","password":"123456"}'))
    await recorder.promise()
    expect(screenshotSaved.called).is.ok
    expect('Scenario_with_data_driven.failed.png').is.equal(screenshotSaved.getCall(0).args[0])
  })

  it('should create screenshot on fail', async () => {
    screenshotOnFail({})
    event.dispatcher.emit(event.test.failed, createTest('test1'))
    await recorder.promise()
    expect(screenshotSaved.called).is.ok
    expect('test1.failed.png').is.equal(screenshotSaved.getCall(0).args[0])
  })

  it('should not leave a timer after the screenshot is saved', async () => {
    const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      screenshotOnFail({})
      event.dispatcher.emit(event.test.failed, createTest('test1'))
      await recorder.promise()
      expect(screenshotSaved.called).is.ok
      expect(clock.countTimers()).to.equal(0)
    } finally {
      clock.restore()
    }
  })

  it('should create screenshot with unique name', async () => {
    screenshotOnFail({ uniqueScreenshotNames: true })

    const test = createTest('test1')
    const suite = deserializeSuite({ title: 'suite1' })
    test.addToSuite(suite)

    event.dispatcher.emit(event.test.failed, test)
    await recorder.promise()
    expect(screenshotSaved.called).is.ok
    expect(screenshotSaved.getCall(0).args[0]).not.to.include('/')
    expect(`test1_${test.uid}.failed.png`).is.equal(screenshotSaved.getCall(0).args[0])
  })

  it('should create screenshot with unique name when uid is null', async () => {
    screenshotOnFail({ uniqueScreenshotNames: true })

    const test = createTest('test1')
    event.dispatcher.emit(event.test.failed, test)
    await recorder.promise()
    expect(screenshotSaved.called).is.ok
    const fileName = screenshotSaved.getCall(0).args[0]
    const regexpFileName = /test1_[0-9]{13}.failed.png/

    expect(fileName.match(regexpFileName).length).is.equal(1)
  })

  it('should not save screenshot in BeforeSuite', async () => {
    screenshotOnFail({ uniqueScreenshotNames: true })
    const test = createTest('test1')
    event.dispatcher.emit(event.test.failed, test, null, 'BeforeSuite')
    await recorder.promise()
    expect(!screenshotSaved.called).is.ok
  })

  it('should not save screenshot in AfterSuite', async () => {
    screenshotOnFail({ uniqueScreenshotNames: true })
    const test = createTest('test1')
    event.dispatcher.emit(event.test.failed, test, null, 'AfterSuite')
    await recorder.promise()
    expect(!screenshotSaved.called).is.ok
  })

  describe('artifacts', () => {
    let outputDir
    let previousOutputDir

    beforeEach(() => {
      previousOutputDir = store._outputDir
      outputDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codeceptjs-screenshot-'))
      store.outputDir = outputDir
    })

    afterEach(() => {
      store.outputDir = previousOutputDir
      fs.rmSync(outputDir, { recursive: true, force: true })
    })

    it('should record the screenshot saved by the helper', async () => {
      screenshotSaved = sinon.stub().callsFake(fileName => fs.writeFileSync(path.join(outputDir, fileName), ''))
      container.clear({
        WebDriver: {
          options: {},
          saveScreenshot: screenshotSaved,
        },
      })
      screenshotOnFail({})
      const test = createTest('test1')
      event.dispatcher.emit(event.test.failed, test)
      await recorder.promise()
      expect(test.artifacts.screenshot).to.equal(path.join(outputDir, 'test1.failed.png'))
    })

    it('should not record a screenshot the helper did not save', async () => {
      screenshotOnFail({})
      const test = createTest('test1')
      event.dispatcher.emit(event.test.failed, test)
      await recorder.promise()
      expect(screenshotSaved.called).is.ok
      expect(test.artifacts.screenshot).to.be.undefined
    })
  })

  describe('Data() scenarios', () => {
    let savedFilenames = []

    beforeEach(() => {
      savedFilenames = []

      // Override screenshotSaved to capture filenames
      screenshotSaved = sinon.stub().callsFake(filename => {
        savedFilenames.push(filename)
        return Promise.resolve()
      })

      container.clear({
        WebDriver: {
          options: {},
          saveScreenshot: screenshotSaved,
        },
      })
    })

    afterEach(() => {
      event.dispatcher.removeAllListeners(event.test.failed)
    })

    it('should generate unique screenshot names for Data() iterations with uniqueScreenshotNames: true', async () => {
      screenshotOnFail({ uniqueScreenshotNames: true })

      // Simulate Data() test scenario - same test title, different data
      const dataScenario1 = createTest('test something | {"nr":"1","url":"http://codecept.io"}')
      const dataScenario2 = createTest('test something | {"nr":"2","url":"http://playwright.dev"}')

      // Both tests don't have uid (typical for Data() scenarios)
      dataScenario1.uid = null
      dataScenario2.uid = null

      // Use fake timers to control timing but allow small progression
      const clock = sinon.useFakeTimers(1731340123000)

      // Emit first failure
      event.dispatcher.emit(event.test.failed, dataScenario1)
      await recorder.promise()

      // Advance time slightly (simulate quick succession like Data() iterations)
      clock.tick(100) // 100ms later

      // Emit second failure
      event.dispatcher.emit(event.test.failed, dataScenario2)
      await recorder.promise()

      clock.restore()

      // Verify both screenshots were attempted
      expect(screenshotSaved.callCount).to.equal(2)

      // Get the generated filenames
      const filename1 = savedFilenames[0]
      const filename2 = savedFilenames[1]

      // Verify filenames are different (no collision)
      expect(filename1).to.not.equal(filename2, `Screenshot filenames should be unique for Data() iterations. Got: ${filename1} and ${filename2}`)

      // Verify both contain the base test name (without data part)
      expect(filename1).to.include('test_something')
      expect(filename2).to.include('test_something')

      // Verify both have unique suffixes (timestamp-based)
      expect(filename1).to.match(/test_something_[0-9]{13}\.failed\.png/)
      expect(filename2).to.match(/test_something_[0-9]{13}\.failed\.png/)
    })

    it('should generate same filename for Data() iterations with uniqueScreenshotNames: false', async () => {
      screenshotOnFail({ uniqueScreenshotNames: false })

      // Same scenario but without unique names
      const dataScenario1 = createTest('test something | {"nr":"1","url":"http://codecept.io"}')
      const dataScenario2 = createTest('test something | {"nr":"2","url":"http://playwright.dev"}')

      // Emit failures
      event.dispatcher.emit(event.test.failed, dataScenario1)
      await recorder.promise()

      event.dispatcher.emit(event.test.failed, dataScenario2)
      await recorder.promise()

      // Verify both screenshots were attempted
      expect(screenshotSaved.callCount).to.equal(2)

      // Get the generated filenames
      const filename1 = savedFilenames[0]
      const filename2 = savedFilenames[1]

      // With uniqueScreenshotNames: false, both should have the same base name
      expect(filename1).to.equal('test_something.failed.png')
      expect(filename2).to.equal('test_something.failed.png')
    })
  })

  // TODO: write more tests for different options
})
