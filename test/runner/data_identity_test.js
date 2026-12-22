import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { parseStringPromise } from 'xml2js'
import { runner } from './consts.js'

describe('data example identity', function () {
  this.timeout(40000)

  for (const args of [['run'], ['run-workers', '2', '--by', 'test'], ['run-workers', '2', '--by', 'pool'], ['run-workers', '2', '--by', 'test', '--grep', 'example 2']]) {
    it(`executes and reports each masked row once with ${args.join(' ')}`, async () => {
      const dir = await mkdtemp(join(tmpdir(), 'codecept-rows-'))
      try {
        const config = join(dir, 'codecept.conf.cjs')
        await writeFile(
          config,
          `exports.config = {
          name: 'examples', tests: './rows_test.cjs', output: './output',
          helpers: {}, plugins: { junitReporter: { enabled: true } }
        }`,
        )
        await writeFile(
          join(dir, 'rows_test.cjs'),
          `
          Feature('accounts')
          Data([{role: secret('masked-admin')}, {role: secret('masked-guest')}]).Scenario('login', ({ current }) => {
            const row = String(current.role) === 'masked-admin' ? 'A' : 'B'
            require('node:fs').appendFileSync(__dirname + '/trace', row)
          })
        `,
        )
        const { stdout, stderr } = await promisify(execFile)(process.execPath, [runner, ...args, '--config', config], { timeout: 30000 })
        assert.doesNotMatch(stdout + stderr, /Duplicate test names|masked-admin|masked-guest/)
        const filtered = args.includes('--grep')
        assert.deepEqual([...(await readFile(join(dir, 'trace'), 'utf8'))].sort(), filtered ? ['B'] : ['A', 'B'])
        const xml = await readFile(join(dir, 'output', 'report.xml'), 'utf8')
        assert.doesNotMatch(xml, /masked-admin|masked-guest/)
        const { testsuites } = await parseStringPromise(xml)
        const names = testsuites.testsuite.flatMap(s => s.testcase.map(t => t.$.name))
        const first = 'login | {"role":"*****"}'
        const second = first + ' [example 2]'
        assert.deepEqual(names.sort(), filtered ? [second] : [first, second])
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })
  }
})
