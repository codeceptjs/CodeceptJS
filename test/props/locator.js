import assert from 'node:assert/strict'
import * as fc from 'fast-check'
import xpath from 'xpath'
import { DOMParser } from '@xmldom/xmldom'
import Locator from '../../lib/locator.js'

const token = fc.constantFrom('a', 'aa', '東京', "'", "a'b", '"', '\'x"', '$&', 'x[y]')
const command = fc.oneof(
  fc.record({ name: fc.constantFrom('withText', 'withoutText', 'withTextEquals', 'withClass', 'withoutClass', 'withAttr', 'withoutAttr'), value: token }),
  fc.record({ name: fc.constant('at'), value: fc.constantFrom(-2, -1, 1, 2) }),
)

const matches = {
  withText: (item, value) => item.includes(value),
  withoutText: (item, value) => !item.includes(value),
  withTextEquals: (item, value) => item === value,
  withClass: (item, value) => item === value,
  withoutClass: (item, value) => item !== value,
  withAttr: (item, value) => item === value,
  withoutAttr: (item, value) => item !== value,
}

export const locatorChain = [
  fc.record({ items: fc.array(token, { minLength: 1, maxLength: 6 }), commands: fc.array(command, { minLength: 1, maxLength: 5 }) }),
  async ({ items, commands }) => {
    const doc = new DOMParser().parseFromString('<root/>', 'application/xml')
    let nodes = items.map(text => {
      const node = doc.createElement('item')
      node.setAttribute('class', 'other ' + text)
      node.setAttribute('label', text)
      node.appendChild(doc.createTextNode(text))
      doc.documentElement.appendChild(node)
      return node
    })
    let locator = new Locator({ xpath: '//item' })
    for (const { name, value } of commands) {
      const original = locator.toXPath()
      const next = locator[name](name.endsWith('Attr') ? { label: value } : value)
      assert.equal(locator.toXPath(), original)
      if (name === 'at') nodes = [nodes.at(value > 0 ? value - 1 : value)].filter(Boolean)
      else nodes = nodes.filter(node => matches[name](node.textContent, value))
      const actual = xpath.select(next.toXPath(), doc)
      assert.equal(actual.length, nodes.length)
      actual.forEach((node, index) => assert.equal(node, nodes[index]))
      locator = next
    }
  },
]
