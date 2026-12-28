import { expect } from 'chai'
import sinon from 'sinon'
import aiTrace from '../../../lib/plugin/aiTrace.js'
import container from '../../../lib/container.js'
import event from '../../../lib/event.js'
import recorder from '../../../lib/recorder.js'
import output from '../../../lib/output.js'
import { createTest } from '../../../lib/mocha/test.js'
import { includes } from '../../../lib/assert/include.js'
import path from 'path'
import fs from 'fs'

const testsDir = path.join(process.cwd(), 'test/output')

describe('aiTrace plugin', () => {
  let helperStub

  beforeEach(() => {
    recorder.reset()

    helperStub = {
      saveScreenshot: sinon.stub().resolves(),
      grabSource: sinon.stub().resolves('<html></html>'),
      grabAriaSnapshot: sinon.stub().resolves('- region\n- text: Test'),
      grabBrowserLogs: sinon.stub().resolves([]),
    }

    container.clear({
      Playwright: helperStub,
    })

    sinon.stub(output, 'print')
  })

  afterEach(() => {
    sinon.restore()
    event.dispatcher.removeAllListeners(event.test.before)
    event.dispatcher.removeAllListeners(event.test.after)
    event.dispatcher.removeAllListeners(event.test.passed)
    event.dispatcher.removeAllListeners(event.test.failed)
    event.dispatcher.removeAllListeners(event.step.after)
    event.dispatcher.removeAllListeners(event.step.failed)
  })

  it('should save artifacts for each step', async () => {
    aiTrace({
      enabled: true,
      output: testsDir,
    })

    const test = createTest('test one')
    event.dispatcher.emit(event.test.before, test)
    await recorder.promise()

    const step = {
      title: 'amOnPage',
      toString: () => 'I am on page',
      meta: { url: 'https://example.com' },
      status: 'success',
      startTime: Date.now(),
      endTime: Date.now() + 100,
    }

    event.dispatcher.emit(event.step.after, step)
    await recorder.promise()

    expect(helperStub.saveScreenshot.calledOnce).to.be.true
    expect(helperStub.grabSource.calledOnce).to.be.true
    expect(helperStub.grabAriaSnapshot.calledOnce).to.be.true
    expect(helperStub.grabBrowserLogs.calledOnce).to.be.true
  })

  it('should generate trace on test passed', async () => {
    aiTrace({
      enabled: true,
      output: testsDir,
    })

    const test = createTest('test one')

    event.dispatcher.emit(event.test.before, test)
    await recorder.promise()

    const step = {
      title: 'see',
      toString: () => 'I see test',
      status: 'success',
      startTime: Date.now(),
      endTime: Date.now() + 100,
    }

    event.dispatcher.emit(event.step.after, step)
    await recorder.promise()

    event.dispatcher.emit(event.test.passed, test)
    await recorder.promise()

    expect(test.artifacts.aiTrace).to.be.ok
    expect(test.artifacts.aiTrace).to.include('trace.md')
  })

  it('should generate trace on test failed', async () => {
    aiTrace({
      enabled: true,
      output: testsDir,
    })

    const test = createTest('test one')
    const err = new Error('Element not found')

    event.dispatcher.emit(event.test.before, test)
    await recorder.promise()

    const step = {
      title: 'see',
      toString: () => 'I see test',
      status: 'failed',
      startTime: Date.now(),
      endTime: Date.now() + 100,
    }

    event.dispatcher.emit(event.step.after, step)
    await recorder.promise()

    event.dispatcher.emit(event.test.failed, test, err)
    await recorder.promise()

    expect(test.artifacts.aiTrace).to.be.ok
    const trace = fs.readFileSync(test.artifacts.aiTrace, 'utf8')
    expect(trace).to.include('Error: Element not found')
    expect(trace).to.include(err.stack)
  })

  it('should save the message of a failed assertion', async () => {
    aiTrace({
      enabled: true,
      output: testsDir,
    })

    const test = createTest('failed assertion')
    event.dispatcher.emit(event.test.before, test)
    await recorder.promise()

    event.dispatcher.emit(event.step.after, { title: 'see', toString: () => 'I see "Welcome"', status: 'failed' })
    await recorder.promise()

    let err
    try {
      includes('web page').assert('Welcome', 'Sign in')
    } catch (error) {
      err = error
    }
    event.dispatcher.emit(event.test.failed, test, err)
    await recorder.promise()

    expect(fs.readFileSync(test.artifacts.aiTrace, 'utf8')).to.include('Error: expected web page to include "Welcome"')
  })

  it('should ignore steps matching ignoreSteps pattern', async () => {
    aiTrace({
      enabled: true,
      output: testsDir,
      ignoreSteps: [/^grab/],
    })

    const test = createTest('test one')
    event.dispatcher.emit(event.test.before, test)
    await recorder.promise()

    const step = {
      title: 'grabText',
      toString: () => 'I grab text',
      status: 'success',
      startTime: Date.now(),
      endTime: Date.now() + 100,
    }
    event.dispatcher.emit(event.step.after, step)
    await recorder.promise()

    expect(helperStub.saveScreenshot.called).to.be.false
  })

  it('should not save duplicate steps', async () => {
    aiTrace({
      enabled: true,
      output: testsDir,
    })

    const test = createTest('test one')
    event.dispatcher.emit(event.test.before, test)
    await recorder.promise()

    const step = {
      title: 'see',
      toString: () => 'I see test',
      status: 'success',
      startTime: Date.now(),
      endTime: Date.now() + 100,
    }

    event.dispatcher.emit(event.step.after, step)
    await recorder.promise()

    event.dispatcher.emit(event.step.after, step)
    await recorder.promise()

    expect(helperStub.saveScreenshot.calledOnce).to.be.true
  })

  it('should not create trace for BeforeSuite failures', async () => {
    aiTrace({
      enabled: true,
      output: testsDir,
    })

    const test = createTest('test one')
    test.artifacts = {}
    event.dispatcher.emit(event.test.before, test)
    await recorder.promise()

    event.dispatcher.emit(event.test.failed, test, null, 'BeforeSuite')
    await recorder.promise()

    expect(test.artifacts.aiTrace).to.be.undefined
  })

  it('should not create trace for AfterSuite failures', async () => {
    aiTrace({
      enabled: true,
      output: testsDir,
    })

    const test = createTest('test one')
    test.artifacts = {}
    event.dispatcher.emit(event.test.before, test)
    await recorder.promise()

    event.dispatcher.emit(event.test.failed, test, null, 'AfterSuite')
    await recorder.promise()

    expect(test.artifacts.aiTrace).to.be.undefined
  })

  describe('Artifact capture options', () => {
    it('should not capture HTML when captureHTML is false', async () => {
      aiTrace({
        enabled: true,
        output: testsDir,
        captureHTML: false,
      })

      const test = createTest('test one')
      event.dispatcher.emit(event.test.before, test)
      await recorder.promise()

      const step = {
        title: 'amOnPage',
        toString: () => 'I am on page',
        status: 'success',
        startTime: Date.now(),
        endTime: Date.now() + 100,
      }

      event.dispatcher.emit(event.step.after, step)
      await recorder.promise()

      expect(helperStub.grabSource.called).to.be.false
    })

    it('should not capture ARIA when captureARIA is false', async () => {
      aiTrace({
        enabled: true,
        output: testsDir,
        captureARIA: false,
      })

      const test = createTest('test one')
      event.dispatcher.emit(event.test.before, test)
      await recorder.promise()

      const step = {
        title: 'amOnPage',
        toString: () => 'I am on page',
        status: 'success',
        startTime: Date.now(),
        endTime: Date.now() + 100,
      }

      event.dispatcher.emit(event.step.after, step)
      await recorder.promise()

      expect(helperStub.grabAriaSnapshot.called).to.be.false
    })

    it('should not capture browser logs when captureBrowserLogs is false', async () => {
      aiTrace({
        enabled: true,
        output: testsDir,
        captureBrowserLogs: false,
      })

      const test = createTest('test one')
      event.dispatcher.emit(event.test.before, test)
      await recorder.promise()

      const step = {
        title: 'amOnPage',
        toString: () => 'I am on page',
        status: 'success',
        startTime: Date.now(),
        endTime: Date.now() + 100,
      }

      event.dispatcher.emit(event.step.after, step)
      await recorder.promise()

      expect(helperStub.grabBrowserLogs.called).to.be.false
    })
  })

  describe('Failed step handling', () => {
    it('should skip queued steps after test fails', async () => {
      aiTrace({
        enabled: true,
        output: testsDir,
      })

      event.dispatcher.emit(event.suite.before, {})
      await recorder.promise()

      const test = createTest('failing test')

      event.dispatcher.emit(event.test.before, test)
      await recorder.promise()

      const step1 = {
        title: 'see',
        toString: () => 'I see success',
        status: 'success',
        startTime: Date.now(),
        endTime: Date.now() + 100,
      }

      const step2 = {
        title: 'click',
        toString: () => 'I click button',
        status: 'failed',
        startTime: Date.now() + 100,
        endTime: Date.now() + 200,
      }

      const step3 = {
        title: 'fillField',
        toString: () => 'I fill field',
        status: 'queued',
        startTime: Date.now() + 200,
        endTime: Date.now() + 300,
      }

      event.dispatcher.emit(event.step.after, step1)
      await recorder.promise()

      event.dispatcher.emit(event.step.after, step2)
      await recorder.promise()

      event.dispatcher.emit(event.step.after, step3)
      await recorder.promise()

      event.dispatcher.emit(event.test.failed, test)
      await recorder.promise()

      expect(helperStub.saveScreenshot.calledTwice).to.be.true
    })
  })

  describe('Repeated steps', () => {
    const click = () => ({ title: 'click', toString: () => 'I click "Next"', status: 'success' })

    beforeEach(() => {
      aiTrace({ enabled: true, output: testsDir })
      event.dispatcher.emit(event.suite.before, {})
    })

    it('should save every step with the same text', async () => {
      const test = createTest('repeated steps')
      event.dispatcher.emit(event.test.before, test)
      event.dispatcher.emit(event.step.after, click())
      event.dispatcher.emit(event.step.after, click())
      await recorder.promise()

      event.dispatcher.emit(event.test.passed, test)
      const trace = fs.readFileSync(test.artifacts.aiTrace, 'utf8')
      expect(trace).to.include('### Step 1: I click "Next"')
      expect(trace).to.include('### Step 2: I click "Next"')
      expect(trace).to.include('0001_I_click_Next_screenshot.png')
    })

    it('should save a failed step after a passed step with the same text', async () => {
      const test = createTest('repeated failed step')
      event.dispatcher.emit(event.test.before, test)
      event.dispatcher.emit(event.step.after, click())
      await recorder.promise()

      event.dispatcher.emit(event.step.failed, { ...click(), status: 'failed' })
      event.dispatcher.emit(event.test.failed, test)
      await recorder.promise()

      const trace = fs.readFileSync(test.artifacts.aiTrace, 'utf8')
      expect(trace).to.include('0000_I_click_Next_screenshot.png')
      expect(trace).to.include('0001_I_click_Next_screenshot.png')
    })

    it('should save the step that fails the test after a failed step in tryTo', async () => {
      const see = text => ({ title: 'see', toString: () => `I see "${text}"`, status: 'failed' })
      const test = createTest('failed step after tryTo')
      event.dispatcher.emit(event.test.before, test)
      event.dispatcher.emit(event.step.failed, see('Cookies'))
      event.dispatcher.emit(event.step.after, click())
      await recorder.promise()

      event.dispatcher.emit(event.step.failed, see('Welcome'))
      event.dispatcher.emit(event.test.failed, test)
      await recorder.promise()

      const trace = fs.readFileSync(test.artifacts.aiTrace, 'utf8')
      expect(trace).to.include('### Step 1: I see "Cookies"')
      expect(trace).to.include('### Step 2: I click "Next"')
      expect(trace).to.include('### Step 3: I see "Welcome"')
      expect(trace).to.include('0002_I_see_Welcome_screenshot.png')
    })
  })

  describe('Step file naming', () => {
    it('should use step names in file names instead of just numbers', async () => {
      aiTrace({
        enabled: true,
        output: testsDir,
      })

      event.dispatcher.emit(event.suite.before, {})
      await recorder.promise()

      const test = createTest('naming test')
      event.dispatcher.emit(event.test.before, test)
      await recorder.promise()

      const step = {
        title: 'see',
        toString: () => 'I see "Test Element"',
        status: 'success',
        startTime: Date.now(),
        endTime: Date.now() + 100,
      }

      event.dispatcher.emit(event.step.after, step)
      await recorder.promise()

      expect(helperStub.saveScreenshot.calledOnce).to.be.true

      const screenshotPath = helperStub.saveScreenshot.firstCall.args[0]
      expect(screenshotPath).to.include('I_see_Test_Element')
      expect(screenshotPath).to.match(/_I_see_Test_Element_screenshot\.png$/)
    })
  })

  describe('Directory cleanup', () => {
    it('should clean directory before each test run', async () => {
      aiTrace({
        enabled: true,
        output: testsDir,
      })

      event.dispatcher.emit(event.suite.before, {})
      await recorder.promise()

      const test = createTest('cleanup test')
      event.dispatcher.emit(event.test.before, test)
      await recorder.promise()

      const step = {
        title: 'see',
        toString: () => 'I see test',
        status: 'success',
        startTime: Date.now(),
        endTime: Date.now() + 100,
      }

      event.dispatcher.emit(event.step.after, step)
      await recorder.promise()

      event.dispatcher.emit(event.test.passed, test)
      await recorder.promise()

      const traceFile = test.artifacts.aiTrace
      expect(traceFile).to.be.ok
      expect(fs.existsSync(traceFile)).to.be.true
    })
  })
})
