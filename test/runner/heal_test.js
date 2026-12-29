import { expect } from 'expect'
import { exec } from 'child_process'
import { codecept_dir, codecept_run } from './consts.js'
import debugFactory from 'debug'
const debug = debugFactory('codeceptjs:tests')

describe('CodeceptJS heal plugin', function () {
  this.timeout(20000)

  it('should finish the test after a healed step', done => {
    exec(`${codecept_run} --config ${codecept_dir}/configs/heal/codecept.conf.js`, { timeout: 15000 }, (err, stdout) => {
      debug(stdout)
      expect(stdout.match(/Code healed successfully by renamed button/g)).toHaveLength(2)
      expect(stdout).toContain('checked sync order placed')
      expect(stdout).toContain('checked async order placed')
      expect(stdout).toContain('2 passed')
      expect(err).toBeFalsy()
      done()
    })
  })
})
