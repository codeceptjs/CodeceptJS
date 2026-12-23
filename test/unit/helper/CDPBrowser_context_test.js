import { expect } from 'chai'
import CDPBrowser from '../../../lib/helper/CDPBrowser.js'

function createHelper({ found = 1, ...config } = {}) {
  const calls = []
  const window = {
    __codecept: {
      run(candidates, action, payload, scope, selection) {
        calls.push({ action, scope })
        if (selection?.strict && found > 1) return { found, strictViolation: true }
        return { found, result: '<button>Edit</button>' }
      },
    },
  }
  const helper = new CDPBrowser({ url: 'http://localhost', waitForAction: 0, ...config })
  helper.cdp = {
    on: () => {},
    send: async (method, { expression }) => ({ result: { value: new Function('window', `return ${expression}`)(window) } }),
  }
  return { helper, calls }
}

describe('CDPBrowser click context', () => {
  const actions = { forceClick: 'click', doubleClick: 'dblclick', rightClick: 'rightclick' }

  for (const [method, action] of Object.entries(actions)) {
    it(`${method} searches inside the context`, async () => {
      const { helper, calls } = createHelper()
      await helper[method]('Edit', '#second')
      expect(calls).to.deep.equal([{ action, scope: [helper._candidates('#second')] }])
    })

    it(`${method} searches the whole page without a context`, async () => {
      const { helper, calls } = createHelper()
      await helper[method]('Edit')
      expect(calls).to.deep.equal([{ action, scope: null }])
    })
  }

  it('describes the elements inside the context when strict mode finds several', async () => {
    const { helper, calls } = createHelper({ found: 2, strict: true })
    const err = await helper.forceClick('Edit', '#second').catch(e => e)
    expect(err.message).to.include('Multiple elements (2)')
    calls.length = 0
    await err.fetchDetails()
    expect(calls).to.not.be.empty
    for (const { scope } of calls) expect(scope).to.deep.equal([helper._candidates('#second')])
  })
})
