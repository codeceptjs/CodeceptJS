import colors from 'chalk'
import fs from 'fs'
import inquirer from 'inquirer'
import { mkdirp } from 'mkdirp'
import path from 'path'
import { fileExists, ucfirst, lcfirst, beautify } from '../utils.js'
import output from '../output.js'
import store from '../store.js'
import generateDefinitions from './definitions.js'
import { getConfig, getTestRoot, safeFileWrite, readConfig } from './utils.js'

let extension = 'js'

const testTemplate = `Feature('{{feature}}');

Scenario('test something', async ({ {{actor}} }) => {

});
`

// generates empty test
export async function test(genPath) {
  const testsPath = getTestRoot(genPath)
  store.codeceptDir = testsPath
  global.codecept_dir = testsPath
  const config = await getConfig(testsPath)
  if (!config) return

  output.print('Creating a new test...')
  output.print('----------------------')

  // `tests` can be an array, or be missing if there are only features. Of a group like {js,ts}, the first item counts.
  const testsPattern = ([config.tests].flat()[0] || `./*_test.${extension}`).replace(/\{([^,{}]*)[^{}]*\}/g, '$1')
  const defaultExt = testsPattern.match(/([^\*/]*?)$/)[1] || `_test.${extension}`

  return inquirer
    .prompt([
      {
        type: 'input',
        name: 'feature',
        message: 'Feature which is being tested (ex: account, login, etc)',
        validate: val => !!val,
      },
      {
        type: 'input',
        message: 'Filename of a test',
        name: 'filename',
        default(answers) {
          return answers.feature.trim().replace(/\s+/g, '_') + defaultExt
        },
      },
    ])
    .then(async result => {
      const testFilePath = path.dirname(path.join(testsPath, testsPattern)).replace(/\*\*$/, '')
      let testFile = path.join(testFilePath, result.filename)
      const ext = path.extname(testFile)
      if (!ext) testFile += defaultExt
      const dir = path.dirname(testFile)
      if (!fileExists(dir)) mkdirp.sync(dir)
      let testContent = testTemplate.replace('{{feature}}', result.feature)

      const containerModule = await import('../container.js')
      const container = containerModule.default || containerModule
      await container.create(config, {})
      // translate scenario test
      if (container.translation().loaded) {
        const vocabulary = container.translation().vocabulary
        testContent = testContent.replace('{{actor}}', container.translation().I)
        if (vocabulary.contexts.Feature) testContent = testContent.replace('Feature', vocabulary.contexts.Feature)
        if (vocabulary.contexts.Scenario) testContent = testContent.replace('Scenario', vocabulary.contexts.Scenario)
        output.print(`Test was created in ${colors.bold(config.translation)} localization. See: https://codecept.io/translation/`)
      } else {
        testContent = testContent.replace('{{actor}}', 'I')
      }
      if (!config.fullPromiseBased) testContent = testContent.replace('async', '')

      if (!safeFileWrite(testFile, testContent)) return
      output.success(`\nTest for ${result.filename} was created in ${testFile}`)
    })
}

const pageObjectTemplate = `const { I } = inject();

export default {

  // insert your locators and methods here
}
`

const poModuleTemplateTS = `const { I } = inject();

export default {

  // insert your locators and methods here
}
`

const poClassTemplate = `const { I } = inject();

class {{name}} {
  constructor() {
    //insert your locators
    // this.button = '#button'
  }
  // insert your methods here
}

// For inheritance
export default new {{name}}();
export { {{name}} };
`

export async function pageObject(genPath, opts) {
  const testsPath = getTestRoot(genPath)
  const config = await getConfig(testsPath)
  const kind = opts.T || 'page'
  if (!config) return

  let configFile = path.join(testsPath, `codecept.conf.${extension}`)

  if (!fileExists(configFile)) {
    extension = 'ts'
    configFile = path.join(testsPath, `codecept.conf.${extension}`)
  }
  output.print(`Creating a new ${kind} object`)
  output.print('--------------------------')

  return inquirer
    .prompt([
      {
        type: 'input',
        name: 'name',
        message: `Name of a ${kind} object`,
        validate: val => !!val,
      },
      {
        type: 'input',
        name: 'filename',
        message: 'Where should it be stored',
        default: answers => `./${kind}s/${answers.name}.${extension}`,
      },
      {
        type: 'list',
        name: 'objectType',
        message: 'What is your preferred object type',
        choices: ['module', 'class'],
        default: 'module',
      },
    ])
    .then(async result => {
      const pageObjectFile = path.join(testsPath, result.filename)
      const dir = path.dirname(pageObjectFile)
      if (!fileExists(dir)) mkdirp.sync(dir)

      let actor = 'actor'

      if (config.include.I) {
        let actorPath = config.include.I
        if (actorPath.charAt(0) === '.') {
          // relative path
          actorPath = path.relative(dir, path.dirname(path.join(testsPath, actorPath))) + actorPath.substring(1) // get an upper level
        }
        actor = `import('${actorPath}')`
      }

      const name = lcfirst(result.name) + ucfirst(kind)
      if (result.objectType === 'module' && extension === 'ts') {
        if (!safeFileWrite(pageObjectFile, poModuleTemplateTS.replace('{{actor}}', actor))) return
      } else if (result.objectType === 'module' && extension === 'js') {
        if (!safeFileWrite(pageObjectFile, pageObjectTemplate.replace('{{actor}}', actor))) return
      } else if (result.objectType === 'class') {
        const content = poClassTemplate.replace(/{{actor}}/g, actor).replace(/{{name}}/g, name)
        if (!safeFileWrite(pageObjectFile, content)) return
      }

      let data = readConfig(configFile)
      config.include[name] = result.filename

      if (!data) throw Error('Config file is empty')
      const include = data.match(/include:[\s\S][^\}]*/i)
      if (include) {
        const entries = include[0].trimEnd()
        const separator = /[{,]$/.test(entries) ? '' : ','
        const currentInclude = `${entries}${separator}\n ${name}:${JSON.stringify(config.include[name])}`
        data = data.replace(include[0], () => `${currentInclude},`)
        fs.writeFileSync(configFile, beautify(data), 'utf-8')
      }

      output.success(`${ucfirst(kind)} object for ${result.name} was created in ${pageObjectFile}`)
      output.print(`${include ? `Your config file (${colors.cyan('include')} section) has included the new created PO` : `Add the new created PO to your config file (${colors.cyan('include')} section)`}:

    include: {
    ...
      ${name}: '${result.filename}',
    },`)

      output.print(`Use ${output.colors.bold(colors.cyan(name))} as parameter in test scenarios to access this object:`)
      output.print(`\nScenario('my new test', ({ I, ${name} })) { /** ... */ }\n`)

      try {
        await generateDefinitions(testsPath, {})
      } catch (_err) {
        output.print(`Run ${colors.green('npx codeceptjs def')} to update your types to get auto-completion for object.`)
      }
    })
}

const helperTemplate = `import Helper from '@codeceptjs/helper';

class {{name}} extends Helper {

  // before/after hooks
  /**
   * @protected
   */
  _before() {
    // remove if not used
  }

  /**
   * @protected
   */
  _after() {
    // remove if not used
  }

  // add custom methods here
  // If you need to access other helpers
  // use: this.helpers['helperName']

}

export default {{name}};
`

export async function helper(genPath) {
  const testsPath = getTestRoot(genPath)

  output.print('Creating a new helper')
  output.print('--------------------------')

  return inquirer
    .prompt([
      {
        type: 'input',
        name: 'name',
        message: 'Name of a Helper',
        validate: val => !!val,
      },
      {
        type: 'input',
        name: 'filename',
        message: 'Where should it be stored',
        default: answers => `./${answers.name.toLowerCase()}_helper.${extension}`,
      },
    ])
    .then(result => {
      const name = ucfirst(result.name)
      const helperFile = path.join(testsPath, result.filename)
      const dir = path.dirname(helperFile)
      if (!fileExists(dir)) mkdirp.sync(dir)

      if (!safeFileWrite(helperFile, helperTemplate.replace(/{{name}}/g, name))) return
      output.success(`Helper for ${name} was created in ${helperFile}`)
      output.print(`Update your config file (add to ${colors.cyan('helpers')} section):

helpers: {
  ${name}: {
    require: '${result.filename}',
  },
},
    `)
    })
}

import { fileURLToPath } from 'url'
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const healTemplate = fs.readFileSync(path.join(__dirname, '../template/heal.js'), 'utf8').toString()

export async function heal(genPath) {
  const testsPath = getTestRoot(genPath)
  const extension = fileExists(path.join(testsPath, 'codecept.conf.ts')) ? 'ts' : 'js'

  output.print('Creating basic heal recipes')
  output.print(`Add your own custom recipes to ./heal.${extension} file`)
  output.print('Require this file in the config file and enable heal plugin:')
  output.print('--------------------------')
  output.print(`
import './heal.js'

export const config = {
  // ...
  plugins: {
    heal: {
      enabled: true
    }
  }
}
  `)

  const healFile = path.join(testsPath, `heal.${extension}`)
  if (!safeFileWrite(healFile, healTemplate)) return
  output.success(`Heal recipes were created in ${healFile}`)
}

export async function properties(genPath) {
  const testsPath = getTestRoot(genPath)
  const templateDir = path.join(__dirname, '../template/properties')
  const propertiesDir = path.join(testsPath, 'properties')
  mkdirp.sync(propertiesDir)

  for (const name of fs.readdirSync(templateDir)) {
    const file = path.join(propertiesDir, name)
    if (safeFileWrite(file, fs.readFileSync(path.join(templateDir, name), 'utf8'))) output.print(`  ${path.relative(testsPath, file)}`)
  }

  output.success(`Default properties were created in ${propertiesDir}`)
  output.print('Enable the properties plugin in the config file:')
  output.print('--------------------------')
  output.print(`
plugins: {
  properties: {
    enabled: true,
    specs: './properties/*.js',
  },
}
`)
  output.print('Or run tests with them once: npx codeceptjs run -p properties')
}

export async function prompt(promptName, genPath) {
  if (!promptName) {
    output.error('Please specify prompt name: writeStep, healStep, or generatePageObject')
    output.print('Usage: npx codeceptjs generate:prompt <promptName>')
    return
  }

  const validPrompts = ['writeStep', 'healStep', 'generatePageObject']
  if (!validPrompts.includes(promptName)) {
    output.error(`Invalid prompt name: ${promptName}`)
    output.print(`Valid prompts: ${validPrompts.join(', ')}`)
    return
  }

  const testsPath = getTestRoot(genPath)

  const promptsDir = path.join(testsPath, 'prompts')
  if (!fileExists(promptsDir)) {
    mkdirp.sync(promptsDir)
  }

  const templatePath = path.join(__dirname, `../template/prompts/${promptName}.js`)
  const promptContent = fs.readFileSync(templatePath, 'utf8')

  const promptFile = path.join(promptsDir, `${promptName}.${extension}`)
  if (!safeFileWrite(promptFile, promptContent)) return

  output.success(`Prompt ${promptName} was created in ${promptFile}`)
  output.print('Customize this prompt to fit your needs.')
  output.print('This prompt will be automatically loaded when AI features are enabled.')
}
