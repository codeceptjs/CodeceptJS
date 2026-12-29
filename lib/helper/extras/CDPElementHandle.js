import Locator from '../../locator.js'

/**
 * Lightweight element handle for `CDPBrowser`. Unlike Puppeteer/WebDriver, `CDPBrowser` never
 * keeps a persistent handle to a DOM node on the Node side — every action re-resolves candidates
 * in-page via `_run`/`_runSelected`. This class stores the candidates and the 1-based index of one
 * specific element within that candidate set, and re-resolves it on demand. It exists to give
 * `grabWebElement(s)` and `MultipleElementsFound.fetchDetails()` something to call
 * `toAbsoluteXPath()`/`toOuterHTML()` on, wrapped by `lib/element/WebElement.js`.
 */

class CDPElementHandle {
  constructor(helper, candidates, index, context = null) {
    this.helper = helper
    this.candidates = candidates
    this.index = index
    this.context = context
  }

  async evaluate(fn, ...args) {
    return this.helper._evaluateOnElement(this.candidates, this.index == null ? null : { index: this.index }, this.context, fn, args)
  }

  async $(locator) {
    const elements = await this.$$(locator)
    return elements[0] || null
  }

  async $$(locator) {
    locator = new Locator(locator, 'css')
    const selector = locator.simplify() || locator.value
    const xpaths = await this.evaluate(
      (el, selector, isXPath) => {
        const absoluteXPath = node => {
          const parts = []
          for (let current = node; current && current.nodeType === 1; current = current.parentElement) {
            let index = 0
            for (let sibling = current.previousSibling; sibling; sibling = sibling.previousSibling) {
              if (sibling.nodeType === 1 && sibling.tagName === current.tagName) index++
            }
            parts.unshift(`${current.tagName.toLowerCase()}[${index + 1}]`)
          }
          return `//${parts.join('/')}`
        }
        if (isXPath) {
          const result = []
          const snapshot = document.evaluate(selector, el, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)
          for (let i = 0; i < snapshot.snapshotLength; i++) result.push(snapshot.snapshotItem(i))
          return result.map(absoluteXPath)
        }
        return Array.from(el.querySelectorAll(selector)).map(absoluteXPath)
      },
      selector,
      locator.isXPath(),
    )
    return (xpaths || []).map(value => new CDPElementHandle(this.helper, [{ type: 'xpath', value }], 1))
  }

  async outerHTML() {
    const res = await this.helper._runSelected(this.candidates, 'outerHTML', null, { index: this.index }, this.context)
    return res.result
  }

  async absoluteXPath() {
    const res = await this.helper._runSelected(this.candidates, 'absoluteXPath', null, { index: this.index }, this.context)
    return res.result
  }
}

export default CDPElementHandle
