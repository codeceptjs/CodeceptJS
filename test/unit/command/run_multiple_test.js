import { expect } from 'chai'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import { globSync } from 'glob'
import { resolvePatterns } from '../../../lib/command/run-multiple.js'
import { createChunks } from '../../../lib/command/run-multiple/chunk.js'
import { createRuns } from '../../../lib/command/run-multiple/collection.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const testRoot = path.join(__dirname, '../../data/sandbox')

describe('run-multiple command', () => {
  describe('createChunks', () => {
    let dir

    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chunks-'))
      for (const file of ['cart_test.js', 'login.test.ts', 'pay.test.feature', 'search.feature']) fs.writeFileSync(path.join(dir, file), '')
    })

    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

    it('should create patterns that glob can match, with features and tests apart', () => {
      const pattern = `${dir.split(path.sep).join('/')}/*`
      const [chunk] = createChunks({ chunks: 1 }, [pattern])
      const names = files => globSync(files).map(file => path.basename(file)).sort()

      expect(names(chunk.tests)).to.eql(['cart_test.js', 'login.test.ts'])
      expect(names(chunk.gherkin.features)).to.eql(['pay.test.feature', 'search.feature'])
    })
  })

  describe('createChunks with grep', () => {
    let dir

    beforeEach(() => {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'grep-'))
    })

    afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

    const grepped = (files, grep) => {
      for (const file in files) fs.writeFileSync(path.join(dir, file), files[file])
      const chunks = createChunks({ grep, chunks: list => [list] }, [`${dir.split(path.sep).join('/')}/*`])
      return Object.keys(files).filter(file => JSON.stringify(chunks).includes(file))
    }

    it('should find the tags of feature files', () => {
      const files = {
        'cart.feature': 'Feature: Cart\n\n  @regression\n  Scenario: add\n    Given I shop\n',
        'login.feature': 'Feature: Login\n\n  Scenario: log in\n    Given I shop\n',
      }
      expect(grepped(files, '@regression')).to.eql(['cart.feature'])
    })

    it('should find tags that are added with tag() and titles on their own line', () => {
      const files = {
        'cart_test.js': "Feature('Cart')\nScenario('add', () => {})\n  .tag('@regression')\n",
        'pay_test.js': "Feature('Pay')\nScenario(\n  'pay @regression',\n  () => {},\n)\n",
        'login_test.js': "Feature('Login')\nScenario('log in', () => {})\n",
      }
      expect(grepped(files, '@regression')).to.eql(['cart_test.js', 'pay_test.js'])
    })
  })

  describe('createRuns', () => {
    const select = (...selectedRuns) => {
      const config = {
        helpers: { FakeDriver: { browser: 'dummy' } },
        multiple: {
          default: { browsers: ['chrome', { browser: 'firefox' }, 'safari'] },
          mobile: { browsers: ['android', 'chrome'] },
        },
      }
      return createRuns(selectedRuns, config).map(run => `${run.getOriginalName()}:${run.getConfig().browser.browser}`)
    }

    it('should run each selected browser of a run', () => {
      expect(select('default:chrome', 'default:safari')).to.eql(['default:chrome', 'default:safari'])
      expect(select('default:firefox', 'mobile:chrome', 'default:chrome')).to.have.members(['default:chrome', 'default:firefox', 'mobile:chrome'])
    })

    it('should run all browsers of a run without a selected browser', () => {
      expect(select('default', 'mobile:android')).to.eql(['default:chrome', 'default:firefox', 'default:safari', 'mobile:android'])
      expect(select('all')).to.have.lengthOf(5)
    })
  })

  describe('createRuns with chunks', () => {
    const files = (run, config = {}) => {
      const chunked = []
      const chunks = list => {
        chunked.push(...list.map(file => path.relative(testRoot, file).split(path.sep).join('/')))
        return [list]
      }
      createRuns(['own'], {
        tests: resolvePatterns(testRoot, './*_test.js'),
        gherkin: { features: resolvePatterns(testRoot, './features/*.feature') },
        helpers: { FileSystem: {} },
        multiple: { own: { chunks, ...run } },
        ...config,
      })
      return chunked
    }

    const tests = resolvePatterns(testRoot, './grep_test.js')
    const gherkin = { features: resolvePatterns(testRoot, './features/tables.feature') }

    it('should use the tests and features of the run', () => {
      expect(files({ tests, gherkin })).to.eql(['grep_test.js', 'features/tables.feature'])
    })

    it('should not use the tests of the run when only features are run', () => {
      expect(files({ tests, gherkin }, { tests: '' })).to.eql(['features/tables.feature'])
    })

    it('should not start a run without tests when the config has no tests and features', () => {
      const config = { helpers: { FileSystem: {} }, multiple: { own: { tests, chunks: 2 } } }
      expect(createRuns(['own'], config)).to.eql([])
    })
  })

  describe('resolvePatterns', () => {
    it('should resolve a pattern that glob can match', () => {
      const pattern = resolvePatterns(testRoot, './features/*.feature')
      expect(path.isAbsolute(pattern)).to.be.true
      expect(globSync(pattern)).to.have.lengthOf(globSync('./features/*.feature', { cwd: testRoot }).length).and.not.be.empty
    })

    it('should resolve each pattern of an array', () => {
      const patterns = resolvePatterns(testRoot, ['./features/checkout.feature', './features/async.feature'])
      expect(patterns).to.have.lengthOf(2)
      patterns.forEach(pattern => expect(globSync(pattern)).to.have.lengthOf(1))
    })
  })
})
