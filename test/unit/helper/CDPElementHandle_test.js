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

  describe('child elements', () => {
    const element = (tagName, previousSibling = null, parentElement = null) => ({ nodeType: 1, tagName, previousSibling, parentElement })
    let html
    let body
    let div
    let buttons
    let matched

    beforeEach(() => {
      html = element('HTML')
      body = element('BODY', element('HEAD'), html)
      div = element('DIV', element('SPAN'), body)
      buttons = []
      for (let i = 0; i < 3; i++) buttons.push(element('BUTTON', buttons[i - 1] || null, div))
      matched = buttons
      global.document = { evaluate: () => ({ snapshotLength: matched.length, snapshotItem: i => matched[i] }) }
      global.XPathResult = { ORDERED_NODE_SNAPSHOT_TYPE: 7 }
      helper._evaluateOnElement = (candidates, selection, context, fn, args) => fn(div, ...args)
    })

    afterEach(() => {
      delete global.document
      delete global.XPathResult
    })

    it('finds children by a css locator and wraps each one as an absolute xpath', async () => {
      div.querySelectorAll = selector => {
        expect(selector).to.equal('button')
        return buttons
      }
      const handle = new CDPElementHandle(helper, [{ type: 'css', value: '#root' }], 1)

      const children = await handle.$$('button')

      expect(children.map(child => child.candidates)).to.eql([
        [{ type: 'xpath', value: '//html[1]/body[1]/div[1]/button[1]' }],
        [{ type: 'xpath', value: '//html[1]/body[1]/div[1]/button[2]' }],
        [{ type: 'xpath', value: '//html[1]/body[1]/div[1]/button[3]' }],
      ])
      expect(children.every(child => child.index === 1)).to.equal(true)
    })

    it('finds children by an xpath locator relative to the element', async () => {
      matched = [buttons[1]]
      const handle = new CDPElementHandle(helper, [{ type: 'css', value: '#root' }], 1)

      const children = await handle.$$('.//button')

      expect(children.map(child => child.candidates[0].value)).to.eql(['//html[1]/body[1]/div[1]/button[2]'])
    })

    it('returns the first child from $() and null when nothing matches', async () => {
      const handle = new CDPElementHandle(helper, [{ type: 'css', value: '#root' }], 1)
      div.querySelectorAll = () => buttons
      expect((await handle.$('button')).candidates[0].value).to.equal('//html[1]/body[1]/div[1]/button[1]')

      div.querySelectorAll = () => []
      expect(await handle.$('button')).to.equal(null)
      expect(await handle.$$('button')).to.eql([])
    })
  })
})
