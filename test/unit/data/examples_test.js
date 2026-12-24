import { expect } from 'chai'
import path from 'path'
import { alignExampleUids } from '../../../lib/data/examples.js'

describe('alignExampleUids', () => {
  const load = (file, uids) => uids.map(uid => ({ file, uid, parent: { title: 'accounts' }, example: { name: 'signup' } }))

  it('recognizes a file loaded by a relative and by an absolute path', () => {
    const recorded = new Map()
    alignExampleUids(load('./signup_test.js', ['fixed', 'generated']), recorded)
    const tests = load(path.resolve('signup_test.js'), ['regenerated', 'fixed'])
    alignExampleUids(tests, recorded)
    expect(tests.map(test => test.uid)).to.eql(['generated', 'fixed'])
  })
})
