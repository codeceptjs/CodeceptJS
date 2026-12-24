import { expect } from 'chai'
import Mocha from 'mocha'
import { Suite } from 'mocha'
import { createTest } from '../../../lib/mocha/test.js'
import codeceptjs from '../../../lib/index.js'
import makeUI from '../../../lib/mocha/ui.js'
import container from '../../../lib/container.js'
import store from '../../../lib/store.js'

global.codeceptjs = codeceptjs

describe('ui', () => {
  let suite
  let context

  beforeEach(async () => {
    await container.clear()
    context = {}
    suite = new Suite('empty')
    makeUI(suite)
    suite.emit('pre-require', context, {}, new Mocha())
  })

  describe('basic constants', () => {
    const constants = ['Before', 'Background', 'BeforeAll', 'After', 'AfterAll', 'Scenario', 'xScenario']

    constants.forEach(c => {
      it(`context should contain ${c}`, () => expect(context[c]).is.ok)
    })

    it('context should contain Feature.only', () => {
      expect(context.Feature.only).is.ok
      expect(context.Feature.only).to.be.a('function')
    })
  })

  describe('Feature', () => {
    let suiteConfig

    it('Feature should return featureConfig', () => {
      suiteConfig = context.Feature('basic suite')
      expect(suiteConfig.suite).is.ok
    })

    it('should contain title', () => {
      suiteConfig = context.Feature('basic suite')
      expect(suiteConfig.suite).is.ok
      expect(suiteConfig.suite.title).eq('basic suite')
      expect(suiteConfig.suite.fullTitle()).eq('basic suite:')
    })

    it('should contain tags', () => {
      suiteConfig = context.Feature('basic suite')
      expect(0).eq(suiteConfig.suite.tags.length)

      suiteConfig = context.Feature('basic suite @very @important')
      expect(suiteConfig.suite).is.ok

      expect(suiteConfig.suite.tags).to.include('@very')
      expect(suiteConfig.suite.tags).to.include('@important')

      suiteConfig.tag('@user')
      expect(suiteConfig.suite.tags).to.include('@user')

      expect(suiteConfig.suite.tags).to.not.include('@slow')
      suiteConfig.tag('slow')
      expect(suiteConfig.suite.tags).to.include('@slow')
    })

    it('should contain tags with letters of any language', () => {
      const title = 'Bestellung @größe @оплата, @支払い @हिंदी (@smoke-2_a)'
      const tags = ['@größe', '@оплата', '@支払い', '@हिंदी', '@smoke-2_a']

      expect(context.Feature(title).suite.tags).to.eql(tags)
      expect(createTest(title, () => {}).tags).to.eql(tags)
    })

    it('retries can be set', () => {
      suiteConfig = context.Feature('basic suite')
      suiteConfig.retry(3)
      expect(3).eq(suiteConfig.suite.retries())
    })

    it('timeout can be set', () => {
      suiteConfig = context.Feature('basic suite')
      expect(0).eq(suiteConfig.suite.timeout())
      suiteConfig.timeout(3)
      expect(3).eq(suiteConfig.suite.timeout())
    })

    it('helpers can be configured', () => {
      suiteConfig = context.Feature('basic suite')
      expect(!suiteConfig.suite.config)
      suiteConfig.config('WebDriver', { browser: 'chrome' })
      expect('chrome').eq(suiteConfig.suite.config.WebDriver.browser)
      suiteConfig.config({ browser: 'firefox' })
      expect('firefox').eq(suiteConfig.suite.config[0].browser)
      suiteConfig.config('WebDriver', () => {
        return { browser: 'edge' }
      })
      expect('edge').eq(suiteConfig.suite.config.WebDriver.browser)
    })

    it('Feature can be skipped', () => {
      suiteConfig = context.Feature.skip('skipped suite')
      expect(suiteConfig.suite.pending).eq(true, 'Skipped Feature must be contain pending === true')
      expect(suiteConfig.suite.opts.skipInfo.message).eq('Skipped due to "skip" on Feature.')
      expect(suiteConfig.suite.opts.skipInfo.skipped).eq(true, 'Skip should be set on skipInfo')
    })

    it('Feature can be skipped via xFeature', () => {
      suiteConfig = context.xFeature('skipped suite')
      expect(suiteConfig.suite.pending).eq(true, 'Skipped Feature must be contain pending === true')
      expect(suiteConfig.suite.opts.skipInfo.message).eq('Skipped due to "skip" on Feature.')
      expect(suiteConfig.suite.opts.skipInfo.skipped).eq(true, 'Skip should be set on skipInfo')
    })

    it('Feature are not skipped by default', () => {
      suiteConfig = context.Feature('not skipped suite')
      expect(suiteConfig.suite.pending).eq(false, 'Feature must not contain pending === true')
      // expect(suiteConfig.suite.opts, undefined, 'Features should have no skip info');
    })

    it('Feature can be skipped', () => {
      suiteConfig = context.Feature.skip('skipped suite')
      expect(suiteConfig.suite.pending).eq(true, 'Skipped Feature must be contain pending === true')
      expect(suiteConfig.suite.opts.skipInfo.message).eq('Skipped due to "skip" on Feature.')
      expect(suiteConfig.suite.opts.skipInfo.skipped).eq(true, 'Skip should be set on skipInfo')
    })

    it('Feature can be skipped via xFeature', () => {
      suiteConfig = context.xFeature('skipped suite')
      expect(suiteConfig.suite.pending).eq(true, 'Skipped Feature must be contain pending === true')
      expect(suiteConfig.suite.opts.skipInfo.message).eq('Skipped due to "skip" on Feature.')
      expect(suiteConfig.suite.opts.skipInfo.skipped).eq(true, 'Skip should be set on skipInfo')
    })

    it('Feature are not skipped by default', () => {
      suiteConfig = context.Feature('not skipped suite')
      expect(suiteConfig.suite.pending).eq(false, 'Feature must not contain pending === true')
      expect(suiteConfig.suite.opts).to.deep.eq({}, 'Features should have no skip info')
    })

    it('Feature can be run exclusively with only', () => {
      // Create a new mocha instance to test grep behavior
      const mocha = new Mocha()
      let grepPattern = null

      // Mock mocha.grep to capture the pattern
      const originalGrep = mocha.grep
      mocha.grep = function (pattern) {
        grepPattern = pattern
        return this
      }

      // Reset environment variable
      store.featureOnly = false

      // Re-emit pre-require with our mocked mocha instance
      suite.emit('pre-require', context, {}, mocha)

      suiteConfig = context.Feature.only('exclusive feature', { key: 'value' })

      expect(suiteConfig.suite.title).eq('exclusive feature')
      expect(suiteConfig.suite.opts).to.deep.eq({ key: 'value' }, 'Feature.only should pass options correctly')
      expect(suiteConfig.suite.pending).eq(false, 'Feature.only must not be pending')
      expect(grepPattern).to.be.instanceOf(RegExp)
      expect(grepPattern.source).eq('^exclusive feature:')
      expect(store.featureOnly).eq(true, 'store.featureOnly should be set')

      // Restore original grep
      mocha.grep = originalGrep
    })

    it('Feature.only should work without options', () => {
      // Create a new mocha instance to test grep behavior
      const mocha = new Mocha()
      let grepPattern = null

      // Mock mocha.grep to capture the pattern
      const originalGrep = mocha.grep
      mocha.grep = function (pattern) {
        grepPattern = pattern
        return this
      }

      // Reset environment variable
      store.featureOnly = false

      // Re-emit pre-require with our mocked mocha instance
      suite.emit('pre-require', context, {}, mocha)

      suiteConfig = context.Feature.only('exclusive feature without options')

      expect(suiteConfig.suite.title).eq('exclusive feature without options')
      expect(suiteConfig.suite.opts).to.deep.eq({}, 'Feature.only without options should have empty opts')
      expect(suiteConfig.suite.pending).eq(false, 'Feature.only must not be pending')
      expect(grepPattern).to.be.instanceOf(RegExp)
      expect(grepPattern.source).eq('^exclusive feature without options:')
      expect(store.featureOnly).eq(true, 'store.featureOnly should be set')

      // Restore original grep
      mocha.grep = originalGrep
    })

    it('Feature should correctly pass options to suite context', () => {
      suiteConfig = context.Feature('not skipped suite', { key: 'value' })
      expect(suiteConfig.suite.opts).to.deep.eq({ key: 'value' }, 'Features should have passed options')
    })

    it('should be able to set metadata', () => {
      suiteConfig = context.Feature('suite')
      const test1 = createTest('test', () => {})
      const test2 = createTest('test2', () => {})
      test1.addToSuite(suiteConfig.suite)
      test2.addToSuite(suiteConfig.suite)

      suiteConfig.meta('key', 'value')

      expect(test1.meta.key).eq('value')
      expect(test2.meta.key).eq('value')
    })
  })

  describe('Scenario', () => {
    let scenarioConfig

    it('Scenario should return scenarioConfig', () => {
      scenarioConfig = context.Scenario('basic scenario')
      expect(scenarioConfig.test).is.ok
    })

    it('should contain title', () => {
      context.Feature('suite')
      scenarioConfig = context.Scenario('scenario')
      expect(scenarioConfig.test.title).eq('scenario')
      expect(scenarioConfig.test.fullTitle()).eq('suite: scenario')
      expect(scenarioConfig.test.tags.length).eq(0)
    })

    it('should contain tags', () => {
      context.Feature('basic suite @cool')

      scenarioConfig = context.Scenario('scenario @very @important')

      expect(scenarioConfig.test.tags).to.include('@cool')
      expect(scenarioConfig.test.tags).to.include('@very')
      expect(scenarioConfig.test.tags).to.include('@important')

      scenarioConfig.tag('@user')
      expect(scenarioConfig.test.tags).to.include('@user')
    })

    it('should dynamically inject dependencies', () => {
      scenarioConfig = context.Scenario('scenario')
      scenarioConfig.injectDependencies({ Data: 'data' })
      expect(scenarioConfig.test.inject.Data).eq('data')
    })

    it('should be able to set metadata', () => {
      scenarioConfig = context.Scenario('scenario')
      scenarioConfig.meta('key', 'value')
      expect(scenarioConfig.test.meta.key).eq('value')
    })

    describe('todo', () => {
      it('should inject skipInfo to opts', () => {
        scenarioConfig = context.Scenario.todo('scenario', () => {
          console.log('Scenario Body')
        })

        expect(scenarioConfig.test.pending).eq(true, 'Todo Scenario must be contain pending === true')
        expect(scenarioConfig.test.opts.skipInfo.message).eq('Test not implemented!')
        expect(scenarioConfig.test.opts.skipInfo.description).to.include("console.log('Scenario Body')")
      })

      it('should contain empty description in skipInfo and empty body', () => {
        scenarioConfig = context.Scenario.todo('scenario')

        expect(scenarioConfig.test.pending).eq(true, 'Todo Scenario must be contain pending === true')
        expect(scenarioConfig.test.opts.skipInfo.description).eq('')
        expect(scenarioConfig.test.body).eq('')
      })

      it('should inject custom opts to opts and without callback', () => {
        scenarioConfig = context.Scenario.todo('scenario', { customOpts: 'Custom Opts' })

        expect(scenarioConfig.test.opts.customOpts).eq('Custom Opts')
      })

      it('should inject custom opts to opts and with callback', () => {
        scenarioConfig = context.Scenario.todo('scenario', { customOpts: 'Custom Opts' }, () => {
          console.log('Scenario Body')
        })

        expect(scenarioConfig.test.opts.customOpts).eq('Custom Opts')
      })
    })

    describe('skip', () => {
      it('should inject custom opts to opts and without callback', () => {
        scenarioConfig = context.Scenario.skip('scenario', { customOpts: 'Custom Opts' })

        expect(scenarioConfig.test.opts.customOpts).eq('Custom Opts')
      })

      it('should inject custom opts to opts and with callback', () => {
        scenarioConfig = context.Scenario.skip('scenario', { customOpts: 'Custom Opts' }, () => {
          console.log('Scenario Body')
        })

        expect(scenarioConfig.test.opts.customOpts).eq('Custom Opts')
      })
    })
  })
})
