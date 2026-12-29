import { AstBuilder, GherkinClassicTokenMatcher, Parser } from '@cucumber/gherkin'
import { IdGenerator } from '@cucumber/messages'
import { Context, Suite } from 'mocha'
import debug from 'debug'
const debugBdd = debug('codeceptjs:bdd')

import event from '../event.js'
import recorder from '../recorder.js'
import { injected, setup, teardown, suiteSetup, suiteTeardown } from './asyncWrapper.js'
import step from '../step/base.js'
import MetaStep from '../step/meta.js'
import DataTableArgument from '../data/dataTableArgument.js'
import transform from '../transform.js'
import { enhanceMochaSuite } from './suite.js'
import { createTest } from './test.js'
import { matchStep } from './bdd.js'

const uuidFn = IdGenerator.uuid()
const builder = new AstBuilder(uuidFn)
const matcher = new GherkinClassicTokenMatcher()
const parser = new Parser(builder, matcher)
parser.stopAtFirstError = false

const gherkinParser = (text, file) => {
  const ast = parser.parse(text)
  let currentLanguage

  if (ast.feature) {
    // Ensure translations are loaded before trying to access them
    currentLanguage = getTranslation(ast.feature.language)
  }

  if (!ast.feature) {
    throw new Error(`No 'Features' available in Gherkin '${file}' provided!`)
  }
  const suite = new Suite(ast.feature.name, new Context())
  enhanceMochaSuite(suite)
  const tags = ast.feature.tags.map(t => t.name)
  suite.title = `${suite.title} ${tags.join(' ')}`.trim()
  suite.tags = tags || []
  suite.comment = ast.feature.description
  suite.feature = ast.feature
  suite.file = file
  suite.timeout(0)

  suite.beforeEach('codeceptjs.before', function (done) {
    // In Mocha, 'this' is the hook Context; currentTest is the running scenario
    setup(this)(done)
  })
  suite.afterEach('codeceptjs.after', function (done) {
    teardown(this)(done)
  })
  suite.beforeAll('codeceptjs.beforeSuite', suiteSetup(suite))
  suite.afterAll('codeceptjs.afterSuite', suiteTeardown(suite))

  const runSteps = async steps => {
    for (const step of steps) {
      const metaStep = new MetaStep(null, step.text)
      metaStep.actor = step.keyword.trim()
      const setMetaStep = step => metaStep.attachTo(step)
      const fn = matchStep(step.text)

      if (step.dataTable) {
        fn.params.push({
          ...step.dataTable,
          parse: () => new DataTableArgument(step.dataTable),
        })
        metaStep.comment = `\n${transformTable(step.dataTable)}`
      }

      if (step.docString) {
        fn.params.push(step.docString)
        metaStep.comment = `\n"""\n${step.docString.content}\n"""`
      }

      step.startTime = Date.now()
      step.match = fn.line
      event.emit(event.bddStep.before, step)
      event.emit(event.bddStep.started, metaStep)
      event.dispatcher.prependListener(event.step.before, setMetaStep)
      try {
        debug(`Step '${step.text}' started...`)
        await fn(...fn.params)
        await recorder.drain()
        debug('Step passed')
        step.status = 'passed'
      } catch (err) {
        debug(`Step failed: ${err?.message}`)
        step.status = 'failed'
        step.err = err
        throw err
      } finally {
        step.endTime = Date.now()
        event.dispatcher.removeListener(event.step.before, setMetaStep)
        event.emit(event.bddStep.finished, metaStep)
        event.emit(event.bddStep.after, step)
      }
    }
  }

  for (const child of ast.feature.children.flatMap(getScenarios)) {
    // Every scenario of a rule runs its own copy of the background, as steps keep the error of their last run
    const runRuleBackground = () => runSteps(structuredClone(child.ruleBackground?.steps || []))

    if (child.background) {
      suite.beforeEach(
        'Before',
        injected(async () => runSteps(child.background.steps), suite, 'before'),
      )
      continue
    }
    const isOutline = child.scenario?.examples.length > 0 || (currentLanguage ? currentLanguage.contexts.ScenarioOutline : 'Scenario Outline') === child.scenario?.keyword
    if (child.scenario && isOutline) {
      let exampleIndex = 0
      for (const examples of child.scenario.examples) {
        if (!examples.tableHeader) continue
        const fields = examples.tableHeader.cells.map(c => c.value)
        for (const example of examples.tableBody) {
          const current = Object.fromEntries(example.cells.map((cell, index) => [fields[index], transform('gherkin.examples', cell.value)]))
          const substitute = text => text.replace(/<([^<>]+)>/g, (token, key) => Object.hasOwn(current, key) ? current[key] : token)
          const tags = child.scenario.tags.map(t => t.name).concat(examples.tags.map(t => t.name))
          const template = child.scenario.name
          const substituted = fields.some(field => template.includes(`<${field}>`))
          const title = substituted ? `${substitute(template)} ${tags.length ? ' ' + tags.join(' ') : ''}` : `${template} ${JSON.stringify(current)} ${tags.join(' ')}`.trim()

          const test = createTest(title, async () => {
            const steps = structuredClone(child.scenario.steps)
            for (const step of steps) {
              step.text = substitute(step.text)
              if (step.docString) step.docString.content = substitute(step.docString.content)
              for (const row of step.dataTable?.rows || []) {
                for (const cell of row.cells) cell.value = substitute(cell.value)
              }
            }
            await runRuleBackground()
            return runSteps(steps)
          })
          test.addToSuite(suite)
          test.example = { index: ++exampleIndex, name: child.scenario.name }
          test.tags = suite.tags.concat(tags)
          test.file = file
        }
      }
      continue
    }

    if (child.scenario) {
      const tags = child.scenario.tags.map(t => t.name)
      const title = `${child.scenario.name} ${tags.join(' ')}`.trim()
      const test = createTest(title, async () => {
        await runRuleBackground()
        return runSteps(child.scenario.steps)
      })
      test.addToSuite(suite)
      test.tags = suite.tags.concat(tags)
      test.file = file
    }
  }

  return suite
}

// Returns the scenarios of a rule as if they were in the feature, or the child of the feature as it is
function getScenarios(child) {
  const { rule } = child
  if (!rule) return [child]

  const background = rule.children.find(ruleChild => ruleChild.background)?.background
  return rule.children
    .filter(ruleChild => ruleChild.scenario)
    .map(({ scenario }) => ({
      ruleBackground: background,
      scenario: {
        ...scenario,
        name: [rule.name, scenario.name].filter(Boolean).join(': '),
        tags: [...rule.tags, ...scenario.tags],
      },
    }))
}

function transformTable(table) {
  let str = ''
  for (const id in table.rows) {
    const cells = table.rows[id].cells
    str += cells
      .map(c => c.value)
      .map(c => c.padEnd(15))
      .join(' | ')
    str += '\n'
  }
  return str
}
// Import translations at module level to avoid async in parser
let translations = null
async function loadTranslations() {
  if (!translations) {
    // Import container to ensure it's initialized
    const Container = await import('../container.js')
    await Container.default.started()

    // Now load translations
    const translationsModule = await import('../../translations/index.js')
    translations = translationsModule.default || translationsModule
  }
  return translations
}

function getTranslation(language) {
  if (!translations) {
    // Translations not loaded yet, return null (will use default)
    return null
  }

  const translationKeys = Object.keys(translations)
  for (const availableTranslation of translationKeys) {
    if (!language) {
      break
    }

    if (availableTranslation.includes(language)) {
      return translations[availableTranslation]
    }
  }
  return null
}

export { loadTranslations }
export default gherkinParser
