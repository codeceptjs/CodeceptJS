import { expect } from 'chai'
import retryFailedStep from '../../../lib/plugin/retryFailedStep.js'
import { tryTo, within } from '../../../lib/effects.js'
import { createTest } from '../../../lib/mocha/test.js'
import session from '../../../lib/session.js'
import store from '../../../lib/store.js'
import container from '../../../lib/container.js'
import event from '../../../lib/event.js'
import recorder from '../../../lib/recorder.js'

describe('retryFailedStep', () => {
  let originalRetries
  let subscriptions
  const events = [event.test.before, event.test.started, event.test.after, event.step.started, event.step.passed]

  beforeEach(() => {
    originalRetries = recorder.retries
    subscriptions = new Map(events.map(name => [name, event.dispatcher.listeners(name)]))
    recorder.retries = []
    container.clear({
      mock: {
        _session: () => {},
      },
    })
    store.autoRetries = false
    recorder.start()
  })

  afterEach(() => {
    store.autoRetries = false
    event.dispatcher.emit(event.step.finished, {})
    recorder.retries = originalRetries
    for (const [name, original] of subscriptions) {
      for (const listener of event.dispatcher.listeners(name)) {
        if (!original.includes(listener)) event.dispatcher.off(name, listener)
      }
    }
  })

  // TODO: These tests pass individually but fail when run with full suite - state management issue
  it.skip('should retry failed step', async () => {
    retryFailedStep({ retries: 2, minTimeout: 1 })
    event.dispatcher.emit(event.test.before, createTest('test'))
    event.dispatcher.emit(event.step.started, { title: 'click' })

    let counter = 0
    await recorder.add(
      () => {
        counter++
        if (counter < 3) {
          throw new Error()
        }
      },
      undefined,
      undefined,
      true,
    )
    return recorder.promise()
  })

  // TODO: These tests pass individually but fail when run with full suite - state management issue
  it.skip('should not retry within', async () => {
    retryFailedStep({ retries: 1, minTimeout: 1 })
    const test = createTest('test')
    event.dispatcher.emit(event.test.before, test)

    let counter = 0
    event.dispatcher.emit(event.step.started, { title: 'click' })
    try {
      within('foo', () => {
        recorder.add(
          () => {
            counter++
            throw new Error()
          },
          undefined,
          undefined,
          true,
        )
      })
      await recorder.promise()
    } catch (e) {
      await recorder.catchWithoutStop(err => err)
    }

    expect(test.opts.conditionalRetries).to.equal(1)
    // expects to retry only once
    expect(counter).to.equal(2)
  })

  describe('config', () => {
    it('applies default retry timing', () => {
      retryFailedStep({})
      const cfg = recorder.retries.find(r => r.deferToScenarioRetries !== undefined)
      expect(cfg.retries).to.equal(3)
      expect(cfg.minTimeout).to.equal(150)
      expect(cfg.maxTimeout).to.equal(10000)
      expect(cfg.factor).to.equal(1.5)
    })

    it('overrides retry timing from config', () => {
      retryFailedStep({ retries: 5, minTimeout: 1000, maxTimeout: 3000, factor: 2 })
      const cfg = recorder.retries.find(r => r.deferToScenarioRetries !== undefined)
      expect(cfg.retries).to.equal(5)
      expect(cfg.minTimeout).to.equal(1000)
      expect(cfg.maxTimeout).to.equal(3000)
      expect(cfg.factor).to.equal(2)
    })

    it('does not leak config between instances', () => {
      retryFailedStep({ retries: 5, minTimeout: 1000 })
      recorder.retries = []
      retryFailedStep({})
      const cfg = recorder.retries.find(r => r.deferToScenarioRetries !== undefined)
      expect(cfg.retries).to.equal(3)
      expect(cfg.minTimeout).to.equal(150)
    })
  })

  describe('wakeOnChange', () => {
    it('does not set beforeRetry by default', () => {
      retryFailedStep({})
      const cfg = recorder.retries.find(r => r.deferToScenarioRetries !== undefined)
      expect(cfg.wakeOnChange).to.equal(false)
      expect(cfg.beforeRetry).to.be.undefined
    })

    it('waits for change on helper with backoff delays', async () => {
      const calls = []
      await container.clear({
        mock: { _session: () => {} },
        watcher: { _waitForChange: async ms => calls.push(ms) },
      })
      retryFailedStep({ wakeOnChange: true })
      const cfg = recorder.retries.find(r => r.deferToScenarioRetries !== undefined)
      await cfg.beforeRetry(2)
      await cfg.beforeRetry(3)
      await cfg.beforeRetry(4)
      expect(calls).to.deep.equal([150, 225, 337.5])
    })

    it('caps delay by maxTimeout', async () => {
      const calls = []
      await container.clear({ watcher: { _waitForChange: async ms => calls.push(ms) } })
      retryFailedStep({ wakeOnChange: true, minTimeout: 100, factor: 10, maxTimeout: 500 })
      const cfg = recorder.retries.find(r => r.deferToScenarioRetries !== undefined)
      await cfg.beforeRetry(2)
      await cfg.beforeRetry(4)
      expect(calls).to.deep.equal([100, 500])
    })

    it('sleeps for the delay when no helper can wait for change', async () => {
      await container.clear({ mock: { _session: () => {} } })
      retryFailedStep({ wakeOnChange: true, minTimeout: 100 })
      const cfg = recorder.retries.find(r => r.deferToScenarioRetries !== undefined)
      const start = Date.now()
      await cfg.beforeRetry(2)
      expect(Date.now() - start).to.be.within(90, 300)
    })

    it('retries failed step through recorder without backoff sleep', async () => {
      const calls = []
      await container.clear({ watcher: { _waitForChange: async ms => calls.push(ms) } })
      retryFailedStep({ retries: 2, minTimeout: 1000, wakeOnChange: true })
      event.dispatcher.emit(event.test.before, createTest('test'))
      event.dispatcher.emit(event.step.started, { title: 'click' })

      let counter = 0
      const start = Date.now()
      recorder.add(
        () => {
          counter++
          if (counter < 3) throw new Error('not yet')
        },
        undefined,
        undefined,
        true,
      )
      await recorder.promise()
      expect(counter).to.equal(3)
      expect(calls).to.deep.equal([1000, 1500])
      expect(Date.now() - start).to.be.lessThan(500)
    })
  })

  it('should not retry steps with wait*', async () => {
    retryFailedStep({ retries: 2, minTimeout: 1 })
    event.dispatcher.emit(event.test.before, createTest('test'))

    let counter = 0
    event.dispatcher.emit(event.step.started, { title: 'waitForElement' })
    try {
      await recorder.add(
        () => {
          counter++
          if (counter < 3) {
            throw new Error()
          }
        },
        undefined,
        undefined,
        true,
      )
      await recorder.promise()
    } catch (e) {
      await recorder.catchWithoutStop(err => err)
    }

    expect(counter).to.equal(1)
    // expects to retry only once
  })

  it('should not retry steps with amOnPage', async () => {
    retryFailedStep({ retries: 2, minTimeout: 1 })
    event.dispatcher.emit(event.test.before, createTest('test'))

    let counter = 0
    event.dispatcher.emit(event.step.started, { title: 'amOnPage' })
    try {
      await recorder.add(
        () => {
          counter++
          if (counter < 3) {
            throw new Error()
          }
        },
        undefined,
        undefined,
        true,
      )
      await recorder.promise()
    } catch (e) {
      await recorder.catchWithoutStop(err => err)
    }

    expect(counter).to.equal(1)
    // expects to retry only once
  })

  it('should not retry an ignored step after a failed step', async () => {
    retryFailedStep({ retries: 2, minTimeout: 1 })
    event.dispatcher.emit(event.test.before, createTest('test'))

    const failedCalls = async title => {
      let counter = 0
      event.dispatcher.emit(event.step.started, { title })
      recorder.add(title, () => {
        counter++
        throw new Error(`${title} failed`)
      })
      await recorder.promise().catch(() => {})
      recorder.reset()
      recorder.start()
      return counter
    }

    expect(await failedCalls('see')).to.equal(3)
    expect(await failedCalls('sendPostRequest')).to.equal(1)
    expect(await failedCalls('see')).to.equal(3)
  })

  it('should add custom steps to ignore', async () => {
    retryFailedStep({ retries: 2, minTimeout: 1, ignoredSteps: ['somethingNew*'] })
    event.dispatcher.emit(event.test.before, createTest('test'))

    let counter = 0
    event.dispatcher.emit(event.step.started, { title: 'somethingNew' })
    try {
      await recorder.add(
        () => {
          counter++
          if (counter < 3) {
            throw new Error()
          }
        },
        undefined,
        undefined,
        true,
      )
      await recorder.promise()
    } catch (e) {
      await recorder.catchWithoutStop(err => err)
    }

    expect(counter).to.equal(1)
    // expects to retry only once
  })

  it('should not treat exact-name ignoredSteps entries as wildcard prefixes', () => {
    // Regression: ignored.indexOf('*') was used as truthy check.
    // -1 is truthy, so entries without '*' were matched via startsWith(slice(0, -1)).
    // ignoredSteps: ['see'] would silently ignore seeElement, seeInField, selectOption, etc.
    retryFailedStep({ retries: 2, minTimeout: 1, ignoredSteps: ['see'] })
    store.autoRetries = true
    const retryConfig = recorder.retries[recorder.retries.length - 1]

    event.dispatcher.emit(event.step.started, { title: 'seeElement' })
    expect(retryConfig.when(new Error()), "'seeElement' must not be ignored when only 'see' is configured").to.equal(true)

    event.dispatcher.emit(event.step.passed, {})

    event.dispatcher.emit(event.step.started, { title: 'see' })
    expect(retryConfig.when(new Error()), "exact match 'see' must still be ignored").to.not.equal(true)
  })

  it('should add custom regexp steps to ignore', async () => {
    retryFailedStep({ retries: 2, minTimeout: 1, ignoredSteps: [/somethingNew/] })
    event.dispatcher.emit(event.test.before, createTest('test'))

    let counter = 0
    event.dispatcher.emit(event.step.started, { title: 'somethingNew' })
    try {
      await recorder.add(
        () => {
          counter++
          if (counter < 3) {
            throw new Error()
          }
        },
        undefined,
        undefined,
        true,
      )
      await recorder.promise()
    } catch (e) {
      await recorder.catchWithoutStop(err => err)
    }

    expect(counter).to.equal(1)
    // expects to retry only once
  })

  // TODO: These tests pass individually but fail when run with full suite - state management issue
  it.skip('should not retry session', async () => {
    retryFailedStep({ retries: 1, minTimeout: 1 })
    event.dispatcher.emit(event.test.before, createTest('test'))
    event.dispatcher.emit(event.step.started, { title: 'click' })
    let counter = 0

    try {
      session('foo', () => {
        recorder.add(
          () => {
            counter++
            throw new Error()
          },
          undefined,
          undefined,
          true,
        )
      })
      await recorder.promise()
    } catch (e) {
      await recorder.catchWithoutStop(err => err)
    }

    // expects to retry only once
    expect(counter).to.equal(2)
  })

  it('should not turn around the chain of retries', () => {
    recorder.retry({
      retries: 2,
      when: err => {
        return err.message === 'someerror'
      },
      identifier: 'test',
    })
    recorder.retry({
      retries: 2,
      when: err => {
        return err.message === 'othererror'
      },
    })

    const getRetryIndex = () => recorder.retries.indexOf(recorder.retries.find(retry => retry.identifier))
    let initalIndex

    recorder.add(
      () => {
        initalIndex = getRetryIndex()
      },
      undefined,
      undefined,
      true,
    )

    recorder.add(
      () => {
        expect(initalIndex).to.equal(getRetryIndex())
      },
      undefined,
      undefined,
      true,
    )
    return recorder.promise()
  })

  // TODO: These tests pass individually but fail when run with full suite - state management issue
  it.skip('should not retry failed step when tryTo plugin is enabled', async () => {
    retryFailedStep({ retries: 2, minTimeout: 1 })
    event.dispatcher.emit(event.test.before, createTest('test'))

    let counter = 0

    // without tryTo effect
    event.dispatcher.emit(event.step.started, { title: 'click' })
    recorder.add('failed step', () => {
      counter++
      if (counter < 3) throw new Error('Ups')
    })
    await recorder.promise()

    expect(counter).to.equal(3)
    counter = 0

    // with tryTo effect
    let res = await tryTo(async () => {
      event.dispatcher.emit(event.step.started, { title: 'click' })
      recorder.add('failed step', () => {
        counter++
        throw new Error('Ups')
      })
      return recorder.promise()
    })
    expect(counter).to.equal(1)
    expect(res).to.equal(false)
  })

  it('should retry failed step when debugMode is enabled', async () => {
    // This test ensures that the retryFailedStep plugin works correctly
    // when store.debugMode is true, which happens with --verbose or --debug flags
    store.debugMode = true

    try {
      retryFailedStep({ retries: 3, minTimeout: 1 })
      event.dispatcher.emit(event.test.before, createTest('test'))
      event.dispatcher.emit(event.step.started, { title: 'seeElement' })

      let counter = 0
      await recorder.add(
        () => {
          counter++
          if (counter < 4) {
            throw new Error('Element not found')
          }
          return 'success'
        },
        undefined,
        undefined,
        true,
      )

      const result = await recorder.promise()

      // Should retry 3 times and succeed on 4th attempt
      expect(counter).to.equal(4)
      expect(result).to.equal('success')
    } finally {
      // Reset to default value
      store.debugMode = false
    }
  })
})
