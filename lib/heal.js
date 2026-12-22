import debugModule from 'debug'
const debug = debugModule('codeceptjs:heal')
import colors from 'chalk'
import recorder from './recorder.js'
import output from './output.js'
import event from './event.js'
import container from './container.js'
import { minimatch } from 'minimatch'

/**
 * @class
 */
class Heal {
  constructor() {
    this.recipes = {}
    this.fixes = []
    this.prepareFns = []
    this.contextName = null
    this.numHealed = 0
  }

  clear() {
    this.recipes = {}
    this.fixes = []
    this.prepareFns = []
    this.contextName = null
    this.numHealed = 0
  }

  addRecipe(name, opts = {}) {
    if (!opts.priority) opts.priority = 0

    if (!opts.fn) throw new Error(`Recipe ${name} should have a function 'fn' to execute`)

    this.recipes[name] = opts
  }

  connectToEvents() {
    event.dispatcher.on(event.suite.before, suite => {
      this.contextName = suite.title
    })

    event.dispatcher.on(event.test.started, test => {
      this.contextName = test.fullTitle()
    })

    event.dispatcher.on(event.test.finished, () => {
      this.contextName = null
    })
  }

  hasCorrespondingRecipes(step) {
    return matchRecipes(this.recipes, this.contextName).filter(r => matchStep(r, step)).length > 0
  }

  async getCodeSuggestions(context) {
    const suggestions = []
    const stepName = context.step?.title
    const recipes = matchRecipes(this.recipes, this.contextName)
      .filter(r => !r.steps || !stepName || r.steps.includes(stepName))
      .filter(r => !context.step || matchWhen(r, context.step))
      .filter(r => !context.error || matchError(r.error, context.error))

    debug('Recipes', recipes)

    const currentOutputLevel = output.level()
    output.level(0)

    try {
      for (const [property, prepareFn] of Object.entries(
        recipes
          .map(r => (r.url ? { url: ({ I }) => I.grabCurrentUrl(), ...r.prepare } : r.prepare))
          .filter(p => !!p)
          .reduce((acc, obj) => ({ ...acc, ...obj }), {}),
      )) {
        if (!prepareFn) continue

        if (context[property]) continue
        try {
          context[property] = await prepareFn(container.support())
        } catch (err) {
          debug(`Preparing ${property} failed`, err)
        }
      }
    } finally {
      output.level(currentOutputLevel)
    }

    for (const recipe of recipes) {
      if (recipe.url && !matchUrl(recipe.url, context.url)) continue
      let snippets = await recipe.fn(context)
      if (!Array.isArray(snippets)) snippets = [snippets]

      suggestions.push({
        name: recipe.name,
        snippets,
      })
    }

    return suggestions.filter(s => !isBlank(s.snippets))
  }

  async healStep(failedStep, error, failureContext = {}) {
    output.debug(`Trying to heal ${failedStep.toCode()} step`)

    Object.assign(failureContext, {
      error,
      step: failedStep,
      prevSteps: failureContext?.test?.steps?.slice(0, -1) || [],
    })

    const suggestions = await this.getCodeSuggestions(failureContext)

    if (suggestions.length === 0) {
      debug('No healing suggestions found')
      throw error
    }

    output.debug(`Received ${suggestions.length} suggestion${suggestions.length === 1 ? '' : 's'}`)

    debug(suggestions)

    for (const suggestion of suggestions) {
      for (const codeSnippet of suggestion.snippets) {
        try {
          debug('Executing', codeSnippet)
          recorder.catch(e => {
            debug(e)
          })

          if (typeof codeSnippet === 'string') {
            const I = container.support('I')
            await eval(codeSnippet)
          } else if (typeof codeSnippet === 'function') {
            await codeSnippet(container.support())
          }
          await recorder.promise()

          this.fixes.push({
            recipe: suggestion.name,
            test: failureContext?.test,
            step: failedStep,
            snippet: codeSnippet,
          })

          if (failureContext?.test) {
            const test = failureContext.test
            let note = `This test was healed by '${suggestion.name}'`
            note += `\n\nReplace the failed code:\n\n`
            note += colors.red(`- ${failedStep.toCode()}\n`)
            note += colors.green(`+ ${codeSnippet}\n`)
            test.addNote('heal', note)
            test.meta.healed = true
          }

          recorder.add('healed', () => output.print(colors.bold.green(`  Code healed successfully by ${suggestion.name}`), colors.gray('(no errors thrown)')))
          this.numHealed++
          // recorder.session.restore();
          return
        } catch (err) {
          debug('Failed to execute code', err)
          recorder.ignoreErr(err) // healing did not help
          recorder.catchWithoutStop(err)
          await recorder.promise() // wait for all promises to resolve
        }
      }
    }
    output.debug(`Couldn't heal the code for ${failedStep.toCode()}`)
    recorder.throw(error)
  }

  static async setDefaultHealers() {
    await import('./template/heal.js')
  }
}

class Recipe {
  constructor(name, skipped = false) {
    if (!name) throw new Error('Heal recipe needs a name')
    this.name = name
    this.skipped = skipped
    this.options = { priority: 0 }
  }

  steps(names) {
    this.options.steps = [names].flat()
    return this
  }

  when(fn) {
    this.options.when = fn
    return this
  }

  error(matcher) {
    this.options.error = matcher
    return this
  }

  url(globs) {
    this.options.url = [globs].flat()
    return this
  }

  grep(pattern) {
    this.options.grep = pattern
    return this
  }

  priority(value) {
    this.options.priority = value
    return this
  }

  prepare(values) {
    this.options.prepare = values
    return this
  }

  fix(fn) {
    this.options.fn = context => this.snippet(fn, context)
    return this.register()
  }

  suggest(fn) {
    this.options.suggest = true
    this.options.fn = fn
    return this.register()
  }

  snippet(fn, context) {
    const run = support => {
      const retryStep = (...args) => support.I[context.step.name](...(args.length ? args : context.step.args))
      return fn(Object.assign(Object.create(support || null), context, { retryStep }))
    }
    run.toString = () => fn.toString()
    return run
  }

  register() {
    if (!this.skipped) heal.addRecipe(this.name, this.options)
    return this
  }
}

const heal = new Heal()

function define(name) {
  return new Recipe(name)
}

define.skip = name => new Recipe(name, true)

export default heal
export { define as Heal }

function matchRecipes(recipes, contextName) {
  return Object.entries(recipes)
    .filter(([, recipe]) => !contextName || !recipe.grep || new RegExp(recipe.grep).test(contextName))
    .sort(([, a], [, b]) => a.priority - b.priority)
    .map(([name, recipe]) => {
      recipe.name = name
      return recipe
    })
    .filter(r => !!r.fn)
}

function matchStep(recipe, step) {
  if (recipe.steps && !recipe.steps.includes(step.title)) return false
  return matchWhen(recipe, step)
}

function matchWhen(recipe, step) {
  if (!recipe.when) return true
  try {
    return !!recipe.when(step)
  } catch (err) {
    debug(`Recipe ${recipe.name} failed to match the step`, err)
    return false
  }
}

function matchError(matcher, error) {
  if (!matcher) return true
  const message = error?.message || String(error)
  if (matcher instanceof RegExp) return matcher.test(message)
  if (typeof matcher === 'function') return !!matcher(error)
  return message.includes(matcher)
}

function matchUrl(globs, url) {
  if (!url) return false
  let path = url
  try {
    path = new URL(url).pathname
  } catch {}
  return globs.some(glob => minimatch(path, glob) || minimatch(url, glob))
}

function isBlank(value) {
  return value == null || (Array.isArray(value) && value.length === 0) || (typeof value === 'object' && Object.keys(value).length === 0) || (typeof value === 'string' && value.trim() === '')
}
