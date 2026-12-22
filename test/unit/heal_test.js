import { expect } from 'chai'
import heal, { Heal } from '../../lib/heal.js'
import recorder from '../../lib/recorder.js'
import Step from '../../lib/step.js'

describe('heal', () => {
  beforeEach(() => {
    heal.clear()
    recorder.reset()
    recorder.start()
    global.inject = () => ({}) // Mock inject function for heal tests
    global.container = {
      // Mock container for heal tests
      support: name => ({}),
    }
  })

  it('should collect recipes', () => {
    heal.addRecipe('reload', {
      priority: 10,
      steps: ['click'],
      fn: async () => {
        return ({ I }) => {
          I.refreshPage()
        }
      },
    })

    expect(heal.hasCorrespondingRecipes({ title: 'click' })).to.be.true
  })

  it('should respect the priority of recipes', async () => {
    heal.addRecipe('secondPrior', {
      priority: 2,
      steps: ['click'],
      fn: async () => {
        return ({ I }) => {
          I.refreshPage()
        }
      },
    })

    heal.addRecipe('firstPrior', {
      priority: 1,
      steps: ['refresh'],
      fn: async () => {
        return ({ I }) => {
          I.refreshPage()
          I.refreshPage()
        }
      },
    })

    expect((await heal.getCodeSuggestions({}))[0].name).to.equal('firstPrior')
    expect((await heal.getCodeSuggestions({}))[1].name).to.equal('secondPrior')
  })

  it('should have corresponding recipes', () => {
    heal.recipes = { test: { steps: ['step1', 'step2'], fn: () => {} } }
    heal.contextName = 'TestSuite'
    const result = heal.hasCorrespondingRecipes({ title: 'step1' })
    expect(result).to.be.true
  })

  it('should get code suggestions', async () => {
    heal.recipes = { test: { prepare: { prop: () => 'value' }, fn: () => 'snippet' } }
    heal.contextName = 'TestSuite'
    const suggestions = await heal.getCodeSuggestions({})
    expect(suggestions).to.deep.equal([{ name: 'test', snippets: ['snippet'] }])
  })

  it('should heal failed steps', async () => {
    let isHealed = false
    heal.addRecipe('reload', {
      priority: 10,
      steps: ['click'],
      fn: async () => {
        return () => {
          isHealed = true
        }
      },
    })

    await heal.healStep(new Step('click'), new Error('test error'))

    expect(isHealed).to.be.true
  })

  it('should match tests by grep', () => {
    heal.addRecipe('reload', {
      priority: 10,
      grep: '@slow',
      steps: ['step1'],
      fn: () => {},
    })

    heal.contextName = 'TestSuite @slow'
    expect(heal.hasCorrespondingRecipes({ title: 'step1' })).to.be.true
    heal.contextName = 'TestSuite @fast'
    expect(heal.hasCorrespondingRecipes({ title: 'step1' })).not.to.be.true
  })

  it('should contain info', async () => {
    let isHealed = false
    let passedOpts = null
    heal.addRecipe('reload', {
      priority: 10,
      steps: ['click'],
      fn: async opts => {
        passedOpts = opts
        return () => {
          isHealed = true
        }
      },
    })

    await heal.healStep(new Step('click'), new Error('Ups'), { test: { title: 'test' } })

    expect(isHealed).to.be.true
    expect(passedOpts).to.haveOwnProperty('test')
    expect(passedOpts).to.haveOwnProperty('error')
    expect(passedOpts).to.haveOwnProperty('step')
    expect(passedOpts).to.haveOwnProperty('prevSteps')
    expect(passedOpts.error.message).to.eql('Ups')
  })

  describe('Heal()', () => {
    const run = async (step, error, context = {}) => {
      const [suggestion] = await heal.getCodeSuggestions({ step, error, ...context })
      return suggestion
    }

    it('registers a recipe on fix()', () => {
      Heal('reload').priority(5).steps('click').fix(() => {})
      expect(heal.recipes.reload.priority).to.equal(5)
      expect(heal.recipes.reload.steps).to.deep.equal(['click'])
      expect(heal.hasCorrespondingRecipes(new Step({}, 'click'))).to.be.true
      expect(heal.hasCorrespondingRecipes(new Step({}, 'see'))).to.be.false
    })

    it('does not register skipped recipes', () => {
      Heal.skip('reload').fix(() => {})
      expect(heal.recipes).to.be.empty
    })

    it('matches steps with when()', () => {
      Heal('submit').when(step => step.name === 'click' && step.args[0] === 'Submit').fix(() => {})
      const step = new Step({}, 'click')
      step.args = ['Submit']
      expect(heal.hasCorrespondingRecipes(step)).to.be.true
      step.args = ['Cancel']
      expect(heal.hasCorrespondingRecipes(step)).to.be.false
    })

    it('ignores recipes whose when() throws', () => {
      Heal('broken').when(() => { throw new Error('bad') }).fix(() => {})
      expect(heal.hasCorrespondingRecipes(new Step({}, 'click'))).to.be.false
    })

    it('matches errors by string, RegExp and function', async () => {
      Heal('byString').error('intercepts pointer').fix(() => {})
      Heal('byRegExp').error(/not attached/i).fix(() => {})
      Heal('byFn').error(err => err.code === 'E401').fix(() => {})

      const names = async error => (await heal.getCodeSuggestions({ step: new Step({}, 'click'), error })).map(s => s.name)
      expect(await names(new Error('<div> intercepts pointer events'))).to.deep.equal(['byString'])
      expect(await names(new Error('Element is NOT ATTACHED'))).to.deep.equal(['byRegExp'])
      expect(await names(Object.assign(new Error('nope'), { code: 'E401' }))).to.deep.equal(['byFn'])
      expect(await names(new Error('other'))).to.be.empty
    })

    it('matches url globs against the path', async () => {
      Heal('account').url('/account/**').fix(() => {})
      expect(await run(new Step({}, 'click'), new Error('x'), { url: 'http://localhost/account/settings/1' })).to.exist
      expect(await run(new Step({}, 'click'), new Error('x'), { url: 'http://localhost/login' })).to.be.undefined
    })

    it('passes context and retryStep to fix()', async () => {
      const calls = []
      let received
      Heal('retry').fix(context => {
        received = context
        context.retryStep()
        context.retryStep('Other')
      })
      const step = new Step({}, 'click')
      step.args = ['Submit', '#form']
      const error = new Error('fail')
      const { snippets } = await run(step, error)
      snippets[0]({ I: { click: (...args) => calls.push(args) } })

      expect(received.step).to.equal(step)
      expect(received.error).to.equal(error)
      expect(received.I).to.have.property('click')
      expect(calls).to.deep.equal([['Submit', '#form'], ['Other']])
    })

    it('shows the fix source as the snippet', async () => {
      const fix = ({ I }) => I.refreshPage()
      Heal('reload').fix(fix)
      const { snippets } = await run(new Step({}, 'click'), new Error('x'))
      expect(String(snippets[0])).to.equal(fix.toString())
    })

    it('marks suggest() recipes as suggestions', async () => {
      Heal('ai').prepare({ html: () => '<body></body>' }).suggest(({ html }) => `I.click('${html}')`)
      expect(heal.recipes.ai.suggest).to.be.true
      const { snippets } = await run(new Step({}, 'click'), new Error('x'))
      expect(snippets).to.deep.equal(["I.click('<body></body>')"])
    })

    it('heals a step with retryStep', async () => {
      const calls = []
      Heal('retry').fix(({ retryStep }) => retryStep())
      const step = new Step({}, 'click')
      step.args = ['Submit']
      const container = (await import('../../lib/container.js')).default
      const support = container.support
      container.support = () => ({ I: { click: (...args) => calls.push(args) } })
      try {
        await heal.healStep(step, new Error('fail'))
      } finally {
        container.support = support
      }
      expect(calls).to.deep.equal([['Submit']])
      expect(heal.fixes[0].recipe).to.equal('retry')
    })

    it('tries the next recipe when the retried step fails', async () => {
      const queued = []
      const container = (await import('../../lib/container.js')).default
      const support = container.support
      container.support = () => ({
        I: {
          refreshPage: () => recorder.add('refreshPage', () => {}),
          click: () =>
            recorder.add('click', () => {
              throw new Error('retry failed')
            }),
        },
      })
      try {
        Heal('retry first')
          .steps('click')
          .priority(1)
          .fix(({ I, retryStep }) => {
            I.refreshPage()
            retryStep()
          })
        Heal('fallback')
          .steps('click')
          .priority(2)
          .fix(() => {
            queued.push('fallback')
          })
        const step = new Step({}, 'click')
        step.args = ['Submit']

        await heal.healStep(step, new Error('fail'))
        await recorder.promise()
      } finally {
        container.support = support
      }
      expect(queued).to.deep.equal(['fallback'])
      expect(heal.fixes.map(fix => fix.recipe)).to.deep.equal(['fallback'])
    })

    it('throws the original error and records no fix when the retried step fails', async () => {
      const container = (await import('../../lib/container.js')).default
      const support = container.support
      container.support = () => ({
        I: {
          click: () =>
            recorder.add('click', () => {
              throw new Error('retry failed')
            }),
        },
      })
      try {
        Heal('retry').fix(({ retryStep }) => {
          retryStep()
        })
        const step = new Step({}, 'click')
        step.args = ['Submit']

        await heal.healStep(step, new Error('fail'))
        let thrown
        try {
          await recorder.promise()
        } catch (err) {
          thrown = err
        }
        expect(thrown.message).to.equal('fail')
        expect(heal.fixes).to.deep.equal([])
      } finally {
        container.support = support
      }
    })
  })
})
