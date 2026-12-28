import * as chai from 'chai';
chai.should();
import path from 'path';
import { expect } from 'expect';
import { exec } from 'child_process';
import { fileURLToPath } from 'url';
import figures from 'figures';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const runner = path.join(__dirname, '/../../bin/codecept.js')
const codecept_dir = path.join(__dirname, '/../data/sandbox')
const codecept_run = `node ${runner} dry-run`
const codecept_run_config = (config, grep) => `${codecept_run} --config ${codecept_dir}/${config} ${grep ? `--grep "${grep}"` : ''}`
const char = figures.checkboxOff

describe('dry-run command', () => {
  before(() => {
    process.chdir(codecept_dir)
  })

  it('should be executed with config path', done => {
    process.chdir(__dirname)
    exec(`${codecept_run_config('codecept.js')}`, (err, stdout) => {
      expect(stdout).toContain('Filesystem') // feature
      expect(stdout).toContain('check current dir') // test name
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should list all tests', done => {
    process.chdir(__dirname)
    exec(`${codecept_run_config('codecept.js')}`, (err, stdout) => {
      expect(stdout).toContain('Filesystem') // feature
      expect(stdout).toContain('check current dir') // test name
      expect(stdout).toContain('No tests were executed')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should list only the tests of the given file', done => {
    exec(`${codecept_run} fs_test.js --config ${codecept_dir}/codecept.js`, (err, stdout) => {
      expect(stdout).toContain('check current dir')
      expect(stdout).toContain('Total: 1 suites | 1 tests')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should list tests with the same title in different features', done => {
    exec(`${codecept_run_config('configs/dry-run-same-titles')}`, (err, stdout) => {
      const lines = stdout.split('\n').map(line => line.replace(/ -- .*/, '').trim())
      for (const feature of ['Orders', 'Products']) {
        const start = lines.indexOf(feature)
        expect(lines.slice(start, start + 3)).toEqual([feature, `${char} opens the list`, `${char} deletes an item`])
      }
      expect(stdout).toContain('Total: 2 suites | 4 tests')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should not run actual steps', done => {
    exec(`${codecept_run_config('codecept.flaky.js')}`, (err, stdout) => {
      expect(stdout).toContain('Flaky') // feature
      expect(stdout).toContain('Not so flaky test') // test name
      expect(stdout).toContain('Old style flaky') // test name
      expect(stdout).toContain('No tests were executed')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should not run helper hooks', done => {
    exec(`${codecept_run_config('codecept.testhooks.json')} --debug`, (err, stdout) => {
      const lines = stdout.match(/\S.+/g)

      expect(lines).not.toEqual(
        expect.arrayContaining(["Helper: I'm initialized", "Helper: I'm simple BeforeSuite hook", "Helper: I'm simple Before hook", "Helper: I'm simple After hook", "Helper: I'm simple AfterSuite hook"]),
      )

      expect(lines).toEqual(expect.arrayContaining(["Test: I'm simple BeforeSuite hook", "Test: I'm simple Before hook", "Test: I'm simple After hook", "Test: I'm simple AfterSuite hook"]))

      expect(stdout).toContain('OK  | 1 passed')
      expect(stdout).toContain('No tests were executed')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should display meta steps and substeps', done => {
    exec(`${codecept_run_config('configs/pageObjects/codecept.po.js')} --debug`, (err, stdout) => {
      const lines = stdout.split('\n')
      expect(lines).toEqual(
        expect.arrayContaining([
          '  check current dir',
          '    I open dir "aaa"',
          '      I am in path "."',
          '      I see file "codecept.class.js"',
          '    On MyPage: has file "First arg", "Second arg"',
          '      I see file "codecept.class.js"',
          '      I see file "codecept.po.js"',
          '    I see file "codecept.po.js"',
        ]),
      )
      expect(stdout).toContain('OK  | 1 passed')
      expect(stdout).toContain('No tests were executed')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should run feature files', done => {
    exec(codecept_run_config('codecept.bdd.js') + ' --steps --grep "Checkout process"', (err, stdout) => {
      expect(stdout).toContain('Checkout process') // feature
      expect(stdout).toContain('-- before checkout --')
      expect(stdout).toContain('-- after checkout --')
      // expect(stdout).toContain('In order to buy products'); // test name
      expect(stdout).toContain('Given I have product with $600 price')
      expect(stdout).toContain('And I have product with $1000 price')
      expect(stdout).toContain('Then I should see that total number of products is 2')
      expect(stdout).toContain('And my order amount is $1600')
      expect(stdout).not.toContain('I add item 600') // 'Given' actor's non-gherkin step check
      expect(stdout).not.toContain('I see sum 1600') // 'And' actor's non-gherkin step check
      expect(stdout).toContain('No tests were executed')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should run feature files with regex grep', done => {
    exec(codecept_run_config('codecept.bdd.js') + ' --steps --grep "(?=.*Checkout process)"', (err, stdout) => {
      expect(stdout).toContain('Checkout process') // feature
      expect(stdout).toContain('-- before checkout --')
      expect(stdout).toContain('-- after checkout --')
      // expect(stdout).toContain('In order to buy products'); // test name
      expect(stdout).toContain('Given I have product with $600 price')
      expect(stdout).toContain('And I have product with $1000 price')
      expect(stdout).toContain('Then I should see that total number of products is 2')
      expect(stdout).toContain('And my order amount is $1600')
      expect(stdout).not.toContain('I add item 600') // 'Given' actor's non-gherkin step check
      expect(stdout).not.toContain('I see sum 1600') // 'And' actor's non-gherkin step check
      expect(stdout).toContain('No tests were executed')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should list the tests of a feature that matches grep, like a real run', done => {
    exec(codecept_run_config('codecept.grep.2.js', '@feature_grep'), (err, stdout) => {
      expect(stdout).toContain('@1_grep print message 1')
      expect(stdout).toContain('Total: 1 suites | 2 tests')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should not list the tests that match grep with invert', done => {
    exec(`${codecept_run_config('codecept.grep.2.js', '@feature_grep')} --invert`, (err, stdout) => {
      expect(stdout).not.toContain('@feature_grep')
      expect(stdout).toContain('Total: 0 suites | 0 tests')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should print substeps in debug mode', done => {
    exec(codecept_run_config('codecept.bdd.js') + ' --debug --grep "Checkout process @important"', (err, stdout) => {
      expect(stdout).toContain('Checkout process') // feature
      // expect(stdout).toContain('In order to buy products'); // test name
      expect(stdout).toContain('Given I have product with $600 price')
      expect(stdout).toContain('I add item 600')
      expect(stdout).toContain('And I have product with $1000 price')
      expect(stdout).toContain('I add item 1000')
      expect(stdout).toContain('Then I should see that total number of products is 2')
      expect(stdout).toContain('I see num 2')
      expect(stdout).toContain('And my order amount is $1600')
      expect(stdout).toContain('I see sum 1600')
      expect(stdout).toContain('OK  | 1 passed')
      expect(stdout).toContain('No tests were executed')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should run tests with different data', done => {
    exec(`${codecept_run_config('codecept.ddt.js')} --debug`, (err, stdout) => {
      const output = stdout.replace(/in [0-9]ms/g, '').replace(/\r/g, '')
      expect(output).toContain('OK  | 11 passed')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should work with inject() keyword', done => {
    exec(`${codecept_run_config('configs/pageObjects/codecept.inject.po.js', 'check current dir')} --debug`, (err, stdout) => {
      const lines = stdout.split('\n')
      expect(stdout).toContain('injected')
      expect(lines).toEqual(
        expect.arrayContaining([
          '  check current dir',
          '    I open dir "aaa"',
          '      I am in path "."',
          '      I see file "codecept.class.js"',
          '    On MyPage: has file "uu"',
          '      I see file "codecept.class.js"',
          '      I see file "codecept.po.js"',
          '    I see file "codecept.po.js"',
        ]),
      )
      expect(stdout).toContain('OK  | 1 passed')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should inject page objects via proxy', done => {
    exec(`${codecept_run_config('../inject-fail-example')} --debug`, (err, stdout) => {
      expect(stdout).toContain('newdomain')
      expect(stdout).toContain('veni,vedi,vici')
      expect(stdout).toContain('OK  | 1 passed')
      expect(err).toBeFalsy()
      done()
    })
  })

  it('should enable a particular plugin in dry-mode when passing it to -p', done => {
    exec(`${codecept_run_config('codecept.customLocator.js')} --verbose -p customLocator`, (err, stdout) => {
      expect(stdout).toMatch(/Plugins:[^\n]*customLocator/)
      expect(stdout).toContain("I see element {xpath: .//*[@data-testid='COURSE']//a}")
      expect(stdout).toContain('OK  | 1 passed')
      expect(stdout).toContain('--- DRY MODE: No tests were executed ---')
      expect(err).toBeFalsy()
      done()
    })
  })
})
