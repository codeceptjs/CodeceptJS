import { expect } from 'chai'
import CDPElementHandle from '../../../lib/helper/extras/CDPElementHandle.js'

describe('CDPElementHandle', () => {
  let helper
  let sent

  beforeEach(() => {
    sent = []
    helper = {
      _runSelected: (...args) => {
        sent.push(args)
        return Promise.resolve({ result: '<p>html</p>' })
      },
      _evaluateOnElement: (...args) => {
        sent.push(args)
        return Promise.resolve('evaluated')
      },
    }
  })

  it('passes the within context to outerHTML and absoluteXPath', async () => {
    const handle = new CDPElementHandle(helper, ['c1'], 1, '#area2')

    await handle.outerHTML()
    await handle.absoluteXPath()

    expect(sent).to.have.length(2)
    for (const args of sent) {
      expect(args[0]).to.deep.equal(['c1'])
      expect(args[3]).to.deep.equal({ index: 1 })
      expect(args[4]).to.equal('#area2')
    }
  })

  it('passes the within context to evaluate', async () => {
    const handle = new CDPElementHandle(helper, ['c1'], null, '#area2')

    expect(await handle.evaluate(el => el)).to.equal('evaluated')
    expect(sent[0][2]).to.equal('#area2')
  })

  it('works without a context', async () => {
    const handle = new CDPElementHandle(helper, ['c1'], 1)
    expect(await handle.outerHTML()).to.equal('<p>html</p>')
    expect(sent[0][4]).to.equal(null)
  })
})
