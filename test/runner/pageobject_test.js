import * as chai from 'chai';
chai.should();
import path from 'path';
import { exec } from 'child_process';
import { expect } from 'expect';
import debugFactory from 'debug';
import figures from 'figures';
const debug = debugFactory('codeceptjs:test');
import { fileURLToPath } from 'url';
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const runner = path.join(__dirname, '/../../bin/codecept.js')
const codecept_dir = path.join(__dirname, '/../data/sandbox/configs/pageObjects')
const codecept_run = `node ${runner} run`
const config_run_config = (config, grep) => `${codecept_run} --config ${codecept_dir}/${config} ${grep ? `--grep "${grep}"` : ''}`

describe('CodeceptJS PageObject', () => {
  before(() => {
    process.chdir(codecept_dir)
  })

  describe('Failed PageObject', () => {
    it('should fail if page objects was failed', done => {
      exec(`${config_run_config('codecept.fail_po.js')} --debug`, (err, stdout) => {
        const lines = stdout.split('\n')
        debug(stdout)
        expect(lines).toEqual(
          expect.arrayContaining([
            expect.stringContaining('File notexistfile.js not found in'),
            expect.stringContaining('-- FAILURES'),
            expect.stringContaining(figures.cross + ' I.seeFile("notexistfile.js")'),
            expect.stringContaining(figures.tick + ' I.seeFile("codecept.class.js")'),
            expect.stringContaining(figures.tick + ' I.amInPath(".")'),
          ]),
        )
        expect(stdout).toContain('FAIL  | 0 passed, 1 failed')
        expect(err).toBeTruthy()
        done()
      })
    })
  })

  describe('PageObject as Class', () => {
    it('should inject page objects by class', done => {
      exec(`${config_run_config('codecept.class.js', '@ClassPageObject')} --debug`, (err, stdout) => {
        expect(stdout).not.toContain('classpage.type is not a function')
        expect(stdout).toContain('On classpage: type "Class Page Type"')
        expect(stdout).toContain('I print message "Class Page Type"')
        expect(stdout).toContain('On classpage: purge domains')
        expect(stdout).toContain('I print message "purgeDomains"')
        expect(stdout).toContain('Class Page Type')
        expect(stdout).toContain('OK  | 1 passed')
        expect(err).toBeFalsy()
        done()
      })
    })

    it('should inject page objects by class which nested base clas', done => {
      exec(`${config_run_config('codecept.class.js', '@NestedClassPageObject')} --debug`, (err, stdout) => {
        expect(stdout).not.toContain('classnestedpage.type is not a function')
        expect(stdout).toContain('On classnestedpage: type "Nested Class Page Type"')
        expect(stdout).toContain('user => User1')
        expect(stdout).toContain('I print message "Nested Class Page Type"')
        expect(stdout).toContain('On classnestedpage: purge domains')
        expect(stdout).toContain('I print message "purgeDomains"')
        expect(stdout).toContain('Nested Class Page Type')
        expect(stdout).toContain('OK  | 1 passed')
        expect(err).toBeFalsy()
        done()
      })
    })

    it('should print pretty step log and pretty event log', done => {
      exec(`${config_run_config('codecept.logs.js', 'Print correct arg message')} --steps`, (err, stdout) => {
        expect(stdout).toContain('I get humanize args Logs Page Value')
        expect(stdout).toContain('Start event step: I get humanize args Logs Page Valu')
        expect(stdout).toContain('OK  | 1 passed')
        expect(err).toBeFalsy()
        done()
      })
    })

    it('should print pretty failed step log on stack trace', done => {
      exec(`${config_run_config('codecept.logs.js', 'Error print correct arg message')} --steps`, (err, stdout) => {
        expect(stdout).toContain('I.errorMethodHumanizeArgs(Logs Page Value)')
        expect(stdout).toContain('FAIL  | 0 passed, 1 failed')
        expect(err).toBeTruthy()
        done()
      })
    })
  })

  describe('Show MetaSteps in Log', () => {
    it('should display meta steps and substeps', done => {
      exec(`${config_run_config('codecept.po.js')} --debug`, (err, stdout) => {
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
        expect(err).toBeFalsy()
        done()
      })
    })
  })

  describe('Inject PO in Test', () => {
    it('should work with inject() keyword', done => {
      exec(`${config_run_config('codecept.inject.po.js', 'check current dir')} --debug`, (err, stdout) => {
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
  })

  describe('PageObject with context', () => {
    it('should work when used "this" context on method', done => {
      exec(`${config_run_config('codecept.inject.po.js', 'pageobject with context')} --debug`, (err, stdout) => {
        const lines = stdout.split('\n')
        expect(lines).toEqual(
          expect.arrayContaining([
            '  pageobject with context',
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
  })

  describe('Inject PO in another PO', () => {
    it('should inject page objects via proxy', done => {
      exec(`${config_run_config('../../../inject-fail-example')} --debug`, (err, stdout) => {
        expect(stdout).toContain('newdomain')
        expect(stdout).toContain('veni,vedi,vici')
        expect(stdout).toContain('OK  | 1 passed')
        expect(err).toBeFalsy()
        done()
      })
    })
  })

  describe('PageObject Hooks', () => {
    it('should run _before on first method call and _after after test', done => {
      exec(`${config_run_config('codecept.hooks.js', '@PageObjectHooks$')} --debug`, (err, stdout) => {
        expect(stdout).toContain('HookPage._before called')
        expect(stdout).toContain('HookPage action')
        expect(stdout).toContain('HookPage._after called')
        expect(stdout).toContain('HookPage._afterSuite called')
        const beforeIdx = stdout.indexOf('HookPage._before called')
        const actionIdx = stdout.indexOf('HookPage action')
        const afterIdx = stdout.indexOf('HookPage._after called')
        expect(beforeIdx).toBeLessThan(actionIdx)
        expect(actionIdx).toBeLessThan(afterIdx)
        expect(stdout).toContain('OK  | 1 passed')
        expect(err).toBeFalsy()
        done()
      })
    })

    it('should call _before only once for multiple method calls', done => {
      exec(`${config_run_config('codecept.hooks.js', '@PageObjectHooksMultipleCalls')} --steps`, (err, stdout) => {
        const lines = stdout.split('\n').filter(l => l.trim() === 'HookPage._before called')
        expect(lines).toHaveLength(1)
        expect(stdout).toContain('OK  | 1 passed')
        expect(err).toBeFalsy()
        done()
      })
    })

    it('should not call _before/_after for unused page objects', done => {
      exec(`${config_run_config('codecept.hooks.js', '@PageObjectNotUsed')} --debug`, (err, stdout) => {
        expect(stdout).not.toContain('HookPage._before called')
        expect(stdout).not.toContain('HookPage._after called')
        expect(stdout).toContain('only I used')
        expect(stdout).toContain('OK  | 1 passed')
        expect(err).toBeFalsy()
        done()
      })
    })

    it('should not call _before/_after for page objects without hooks', done => {
      exec(`${config_run_config('codecept.hooks.js', '@PageObjectNoHooksUsed')} --debug`, (err, stdout) => {
        expect(stdout).not.toContain('_before called')
        expect(stdout).toContain('NoHookPage action')
        expect(stdout).toContain('OK  | 1 passed')
        expect(err).toBeFalsy()
        done()
      })
    })
  })

  it('built methods are still available custom I steps_file is added', done => {
    exec(`${config_run_config('codecept.class.js', '@CustomStepsBuiltIn')} --debug`, (err, stdout) => {
      expect(stdout).toContain('Built in say')
      expect(stdout).toContain('Say called from custom step')
      expect(stdout).toContain('OK  | 1 passed')
      expect(err).toBeFalsy()
      done()
    })
  })
})
