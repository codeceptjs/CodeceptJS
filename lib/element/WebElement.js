import { simplifyHtmlElement, cleanHtml } from '../html.js'

const PRELOADED_KEYS = ['tag', 'role', 'name', 'text', 'html', 'attrs', 'visible', 'enabled']

function readElementData(el, maskValue) {
  const normalize = s => String(s || '').replace(/\s+/g, ' ').trim()
  const tag = el.tagName.toLowerCase()
  const type = (el.getAttribute('type') || '').toLowerCase()
  const masked = !!maskValue || (tag === 'input' && type === 'password')
  const mask = '*****'

  let role = el.getAttribute('role')
  if (!role) {
    const inputRoles = { button: 'button', submit: 'button', reset: 'button', image: 'button', checkbox: 'checkbox', radio: 'radio', range: 'slider', number: 'spinbutton', search: 'searchbox' }
    if (tag === 'button') role = 'button'
    else if (tag === 'a' && el.hasAttribute('href')) role = 'link'
    else if (tag === 'input') role = inputRoles[type] || (type === 'hidden' || type === 'file' ? null : 'textbox')
    else if (tag === 'select') role = el.multiple ? 'listbox' : 'combobox'
    else if (tag === 'textarea') role = 'textbox'
    else if (tag === 'dialog') role = 'dialog'
    else if (/^h[1-6]$/.test(tag)) role = 'heading'
  }

  const text = normalize(el.innerText !== undefined ? el.innerText : el.textContent).slice(0, 200)

  const root = el.getRootNode && el.getRootNode().getElementById ? el.getRootNode() : document
  let name = normalize(el.getAttribute('aria-label'))
  if (!name && el.getAttribute('aria-labelledby')) {
    name = normalize(
      el
        .getAttribute('aria-labelledby')
        .split(/\s+/)
        .map(id => root.getElementById(id))
        .filter(Boolean)
        .map(n => n.textContent)
        .join(' '),
    )
  }
  if (!name && el.labels && el.labels.length) name = normalize(Array.from(el.labels).map(l => l.textContent).join(' '))
  if (!name) name = normalize(el.getAttribute('alt') || el.getAttribute('title') || el.getAttribute('placeholder'))
  if (!name) name = text

  const attrs = {}
  for (const attr of Array.from(el.attributes)) {
    const n = attr.name
    if (['id', 'class', 'name', 'type', 'href', 'placeholder', 'data-testid'].includes(n) || n.startsWith('aria-')) attrs[n] = attr.value
  }
  if (['input', 'textarea', 'select'].includes(tag)) {
    if (el.value !== undefined && el.value !== '') attrs.value = masked ? mask : String(el.value)
  } else if (el.hasAttribute('value')) {
    attrs.value = masked ? mask : el.getAttribute('value')
  }
  if (el.hasAttribute('disabled')) attrs.disabled = true
  if (type === 'checkbox' || type === 'radio') attrs.checked = !!el.checked

  const clone = el.cloneNode(false)
  for (const attr of Array.from(clone.attributes)) {
    if (attr.name.startsWith('on') || attr.name.startsWith('data-codecept')) clone.removeAttribute(attr.name)
  }
  if (masked && clone.hasAttribute('value')) clone.setAttribute('value', mask)
  if (!['input', 'select', 'img', 'br', 'hr', 'iframe', 'frame', 'script', 'style', 'svg'].includes(tag) && !(masked && tag === 'textarea')) {
    const inner = el.children.length ? text : normalize(el.textContent).slice(0, 200)
    if (inner) clone.textContent = inner
  }
  const html = clone.outerHTML

  let visible = true
  try {
    const style = window.getComputedStyle(el)
    visible = style.display !== 'none' && style.visibility !== 'hidden' && !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)
  } catch (e) {
    visible = true
  }
  const enabled = !(el.matches && el.matches(':disabled')) && el.getAttribute('aria-disabled') !== 'true'

  return { tag, role: role || null, name, text, html, attrs, visible, enabled }
}

/**
 * Unified WebElement class that wraps native element instances from different helpers
 * and provides a consistent API across all supported helpers (Playwright, WebDriver, Puppeteer).
 */
class WebElement {
  constructor(element, helper) {
    this.element = element
    this.helper = helper
    this.helperType = this._detectHelperType(helper)
    this.preloaded = false
    this.released = false
    this.tag = undefined
    this.role = undefined
    this.name = undefined
    this.text = undefined
    this.html = undefined
    this.attrs = undefined
    this.visible = undefined
    this.enabled = undefined
  }

  get element() {
    if (this.released) throw new Error('Element was released after its step finished')
    return this._element
  }

  set element(element) {
    this._element = element
  }

  /**
   * Read tag, role, accessible name, text, simplified HTML, attributes, visibility and enabled state
   * in a single browser call and store them as plain properties.
   * Never throws: when the element can't be read nothing is stored.
   * @param {object} [opts]
   * @param {boolean} [opts.maskValue=false] mask the value of the element
   * @returns {Promise<WebElement>}
   */
  async preload({ maskValue = false } = {}) {
    if (this.released) return this
    let data
    try {
      data = await this.evaluate(readElementData, maskValue)
    } catch (e) {
      return this
    }
    if (!data || typeof data !== 'object') return this
    for (const key of PRELOADED_KEYS) this[key] = data[key]
    this.html = WebElement.simplifyHtml(data.html)
    this.preloaded = true
    return this
  }

  /**
   * Drop the native element handle. Preloaded properties stay available.
   * @returns {WebElement}
   */
  release() {
    this._element = null
    this.released = true
    return this
  }

  static simplifyHtml(html, maxLength = 300) {
    if (!html) return html
    try {
      html = cleanHtml(html)
        .replace(/<html><head><\/head><body>(.*)<\/body><\/html>/s, '$1')
        .trim()
    } catch (e) {}
    return html.length > maxLength ? html.slice(0, maxLength) + '...' : html
  }

  /**
   * Build a released WebElement from data returned by toJSON()
   * @param {object} data
   * @returns {WebElement}
   */
  static fromJSON(data) {
    const el = new WebElement(null, null)
    if (data && typeof data === 'object') {
      for (const key of PRELOADED_KEYS) el[key] = data[key]
      el.preloaded = true
    }
    return el.release()
  }

  _detectHelperType(helper) {
    if (!helper) return 'unknown'

    let ctor = helper.constructor
    while (ctor && ctor.name) {
      if (ctor.name === 'Playwright') return 'playwright'
      if (ctor.name === 'WebDriver') return 'webdriver'
      if (ctor.name === 'Puppeteer') return 'puppeteer'
      if (ctor.name === 'CDPBrowser') return 'cdpbrowser'
      ctor = Object.getPrototypeOf(ctor)
    }

    return 'unknown'
  }

  /**
   * Get the native element instance
   * @returns {any} Native element (Playwright/Puppeteer ElementHandle or WebdriverIO element)
   */
  getNativeElement() {
    return this.element
  }

  /**
   * Get the helper instance
   * @returns {Helper} Helper instance
   */
  getHelper() {
    return this.helper
  }

  /**
   * Get text content of the element
   * @returns {Promise<string>} Element text content
   */
  async getText() {
    switch (this.helperType) {
      case 'playwright':
        return this.element.textContent()
      case 'webdriver':
        return this.element.getText()
      case 'puppeteer':
        return this.element.evaluate(el => el.textContent)
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Get attribute value of the element
   * @param {string} name Attribute name
   * @returns {Promise<string|null>} Attribute value
   */
  async getAttribute(name) {
    switch (this.helperType) {
      case 'playwright':
        return this.element.getAttribute(name)
      case 'webdriver':
        return this.element.getAttribute(name)
      case 'puppeteer':
        return this.element.evaluate((el, attrName) => el.getAttribute(attrName), name)
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Get property value of the element
   * @param {string} name Property name
   * @returns {Promise<any>} Property value
   */
  async getProperty(name) {
    switch (this.helperType) {
      case 'playwright':
        // For Locator objects, use inputValue() for the 'value' property
        if (name === 'value' && this.element.inputValue) {
          return this.element.inputValue()
        }
        return this.element.evaluate((el, propName) => el[propName], name)
      case 'webdriver':
        return this.element.getProperty(name)
      case 'puppeteer':
        return this.element.evaluate((el, propName) => el[propName], name)
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Get innerHTML of the element
   * @returns {Promise<string>} Element innerHTML
   */
  async getInnerHTML() {
    switch (this.helperType) {
      case 'playwright':
        return this.element.innerHTML()
      case 'webdriver':
        return this.element.getProperty('innerHTML')
      case 'puppeteer':
        return this.element.evaluate(el => el.innerHTML)
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Get value of the element (for input elements)
   * @returns {Promise<string>} Element value
   */
  async getValue() {
    switch (this.helperType) {
      case 'playwright':
        return this.element.inputValue()
      case 'webdriver':
        return this.element.getValue()
      case 'puppeteer':
        return this.element.evaluate(el => el.value)
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Check if element is visible
   * @returns {Promise<boolean>} True if element is visible
   */
  async isVisible() {
    switch (this.helperType) {
      case 'playwright':
        return this.element.isVisible()
      case 'webdriver':
        return this.element.isDisplayed()
      case 'puppeteer':
        return this.element.evaluate(el => {
          const style = window.getComputedStyle(el)
          return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0'
        })
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Check if element is enabled
   * @returns {Promise<boolean>} True if element is enabled
   */
  async isEnabled() {
    switch (this.helperType) {
      case 'playwright':
        return this.element.isEnabled()
      case 'webdriver':
        return this.element.isEnabled()
      case 'puppeteer':
        return this.element.evaluate(el => !el.disabled)
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Check if element exists in DOM
   * @returns {Promise<boolean>} True if element exists
   */
  async exists() {
    try {
      switch (this.helperType) {
        case 'playwright':
          // For Playwright, if we have the element, it exists
          return await this.element.evaluate(el => !!el)
        case 'webdriver':
          // For WebDriver, if we have the element, it exists
          return true
        case 'puppeteer':
          // For Puppeteer, if we have the element, it exists
          return await this.element.evaluate(el => !!el)
        default:
          throw new Error(`Unsupported helper type: ${this.helperType}`)
      }
    } catch (e) {
      return false
    }
  }

  /**
   * Get bounding box of the element
   * @returns {Promise<Object>} Bounding box with x, y, width, height properties
   */
  async getBoundingBox() {
    switch (this.helperType) {
      case 'playwright':
        return this.element.boundingBox()
      case 'webdriver':
        const rect = await this.element.getRect()
        return {
          x: rect.x,
          y: rect.y,
          width: rect.width,
          height: rect.height,
        }
      case 'puppeteer':
        return this.element.boundingBox()
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Click the element
   * @param {Object} [options] Click options
   * @returns {Promise<void>}
   */
  async click(options = {}) {
    switch (this.helperType) {
      case 'playwright':
        return this.element.click(options)
      case 'webdriver':
        return this.element.click()
      case 'puppeteer':
        return this.element.click(options)
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Type text into the element
   * @param {string} text Text to type
   * @param {Object} [options] Type options
   * @returns {Promise<void>}
   */
  async type(text, options = {}) {
    switch (this.helperType) {
      case 'playwright':
        // Playwright Locator objects use fill() instead of type()
        if (this.element.fill) {
          return this.element.fill(text, options)
        }
        return this.element.type(text, options)
      case 'webdriver':
        return this.element.setValue(text)
      case 'puppeteer':
        await this.element.evaluate(el => { el.value = '' })
        return this.element.type(text, options)
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Run a function in the browser with this element as the first argument.
   * @param {Function} fn Browser-side function. Receives the element, then extra args.
   * @param {...any} args Additional arguments passed to the function
   * @returns {Promise<any>} Value returned by fn
   */
  async evaluate(fn, ...args) {
    switch (this.helperType) {
      case 'playwright':
      case 'puppeteer':
        return this.element.evaluate(fn, ...args)
      case 'webdriver':
        return this.helper.executeScript(fn, this.element, ...args)
      case 'cdpbrowser':
        return this.element.evaluate(fn, ...args)
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Focus the element.
   * @returns {Promise<void>}
   */
  async focus() {
    switch (this.helperType) {
      case 'playwright':
        return this.element.focus()
      case 'puppeteer':
        if (this.element.focus) return this.element.focus()
        return this.element.evaluate(el => el.focus())
      case 'webdriver':
        return this.helper.executeScript(el => el.focus(), this.element)
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Type characters via the page/browser keyboard into the focused element.
   * Unlike `type()`, this does not call `.fill()`/`.setValue()`, so it works
   * with contenteditable nodes, iframe bodies, and editor-owned hidden textareas.
   * @param {string} text Text to send
   * @param {Object} [options] Options (e.g. `{ delay }`)
   * @returns {Promise<void>}
   */
  async typeText(text, options = {}) {
    const s = String(text)
    switch (this.helperType) {
      case 'playwright':
      case 'puppeteer':
        return this.helper.page.keyboard.type(s, options)
      case 'webdriver': {
        const ENTER = '\uE007'
        const parts = s.split('\n')
        for (let i = 0; i < parts.length; i++) {
          if (parts[i]) await this.helper.browser.keys(parts[i])
          if (i < parts.length - 1) await this.helper.browser.keys(ENTER)
        }
        return
      }
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Select all content in the focused field and delete it via keyboard input.
   * Sends Ctrl+A and Meta+A (so it works across platforms) followed by Backspace.
   * @returns {Promise<void>}
   */
  async selectAllAndDelete() {
    switch (this.helperType) {
      case 'playwright':
        await this.helper.page.keyboard.press('Control+a').catch(() => {})
        await this.helper.page.keyboard.press('Meta+a').catch(() => {})
        await this.helper.page.keyboard.press('Backspace')
        return
      case 'puppeteer':
        for (const mod of ['Control', 'Meta']) {
          try {
            await this.helper.page.keyboard.down(mod)
            await this.helper.page.keyboard.press('KeyA')
            await this.helper.page.keyboard.up(mod)
          } catch (e) {}
        }
        await this.helper.page.keyboard.press('Backspace')
        return
      case 'webdriver': {
        const b = this.helper.browser
        await b.keys(['Control', 'a']).catch(() => {})
        await b.keys(['Meta', 'a']).catch(() => {})
        await b.keys(['Backspace'])
        return
      }
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Treat this element as an iframe; invoke `fn` with a WebElement wrapping
   * the iframe body. For WebDriver this switches the browser into the frame
   * for the duration of the callback and switches back on exit.
   * @param {function(WebElement): Promise<any>} fn
   * @returns {Promise<any>} Return value of fn
   */
  async inIframe(fn) {
    switch (this.helperType) {
      case 'playwright':
      case 'puppeteer': {
        const frame = await this.element.contentFrame()
        const body = await frame.$('body')
        return fn(new WebElement(body, this.helper))
      }
      case 'webdriver': {
        const browser = this.helper.browser
        await browser.switchFrame(this.element)
        try {
          const body = await browser.$('body')
          return await fn(new WebElement(body, this.helper))
        } finally {
          await browser.switchFrame(null)
        }
      }
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  /**
   * Find first child element matching the locator
   * @param {string|Object} locator Element locator
   * @returns {Promise<WebElement|null>} WebElement instance or null if not found
   */
  async $(locator) {
    let childElement

    switch (this.helperType) {
      case 'playwright':
        // Playwright Locator objects use locator() method
        if (this.element.locator) {
          const childLocator = this.element.locator(this._normalizeLocator(locator))
          // Get the element handle from the locator
          try {
            childElement = await childLocator.elementHandle()
          } catch (e) {
            return null
          }
        } else {
          childElement = await this.element.$(this._normalizeLocator(locator))
        }
        break
      case 'webdriver':
        try {
          childElement = await this.element.$(this._normalizeLocator(locator))
        } catch (e) {
          return null
        }
        break
      case 'puppeteer':
        childElement = await this.element.$(this._normalizeLocator(locator))
        break
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }

    return childElement ? new WebElement(childElement, this.helper) : null
  }

  /**
   * Find all child elements matching the locator
   * @param {string|Object} locator Element locator
   * @returns {Promise<WebElement[]>} Array of WebElement instances
   */
  async $$(locator) {
    let childElements

    switch (this.helperType) {
      case 'playwright':
        // Playwright Locator objects use locator() method
        if (this.element.locator) {
          const childLocator = this.element.locator(this._normalizeLocator(locator))
          // Get all element handles from the locator
          childElements = await childLocator.elementHandles()
        } else {
          childElements = await this.element.$$(this._normalizeLocator(locator))
        }
        break
      case 'webdriver':
        childElements = await this.element.$$(this._normalizeLocator(locator))
        break
      case 'puppeteer':
        childElements = await this.element.$$(this._normalizeLocator(locator))
        break
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }

    return childElements.map(el => new WebElement(el, this.helper))
  }

  /**
   * Normalize locator for element search
   * @param {string|Object} locator Locator to normalize
   * @returns {string} Normalized CSS selector
   * @private
   */
  async toAbsoluteXPath() {
    const xpathFn = (el) => {
      const parts = []
      let current = el
      while (current && current.nodeType === Node.ELEMENT_NODE) {
        let index = 0
        let sibling = current.previousSibling
        while (sibling) {
          if (sibling.nodeType === Node.ELEMENT_NODE && sibling.tagName === current.tagName) {
            index++
          }
          sibling = sibling.previousSibling
        }
        const tagName = current.tagName.toLowerCase()
        const pathIndex = index > 0 ? `[${index + 1}]` : ''
        parts.unshift(`${tagName}${pathIndex}`)
        current = current.parentElement
      }
      return '//' + parts.join('/')
    }

    switch (this.helperType) {
      case 'playwright':
        return this.element.evaluate(xpathFn)
      case 'puppeteer':
        return this.element.evaluate(xpathFn)
      case 'webdriver':
        return this.helper.browser.execute(xpathFn, this.element)
      case 'cdpbrowser':
        return this.element.absoluteXPath()
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  async toOuterHTML() {
    switch (this.helperType) {
      case 'playwright':
        return this.element.evaluate(el => el.outerHTML)
      case 'puppeteer':
        return this.element.evaluate(el => el.outerHTML)
      case 'webdriver':
        return this.helper.browser.execute(el => el.outerHTML, this.element)
      case 'cdpbrowser':
        return this.element.outerHTML()
      default:
        throw new Error(`Unsupported helper type: ${this.helperType}`)
    }
  }

  async toSimplifiedHTML(maxLength = 300) {
    const outerHTML = await this.toOuterHTML()
    return simplifyHtmlElement(outerHTML, maxLength)
  }

  /**
   * Plain-object snapshot of the element: tag, role, accessible name, text, simplified HTML,
   * attributes, visibility and enabled state. Uses preloaded data, preloading first when needed.
   * Suitable for JSON.stringify, log output, MCP tool responses.
   *
   * @returns {Promise<{tag: (string|undefined), role: (string|null|undefined), name: (string|undefined), text: (string|undefined), html: (string|undefined), attrs: (Object|undefined), visible: (boolean|undefined), enabled: (boolean|undefined)}>}
   */
  async describe() {
    if (!this.preloaded) await this.preload()
    return this.preloaded ? this.toJSON() : {}
  }

  toJSON() {
    if (this.preloaded) {
      const data = {}
      for (const key of PRELOADED_KEYS) data[key] = this[key]
      return data
    }
    return `[WebElement ${this.helperType} — call .describe() for a plain-object snapshot or .toSimplifiedHTML() for HTML]`
  }

  _normalizeLocator(locator) {
    if (typeof locator === 'string') {
      return locator
    }

    if (typeof locator === 'object') {
      // Handle CodeceptJS locator objects
      if (locator.css) return locator.css
      if (locator.xpath) return locator.xpath
      if (locator.id) return `#${locator.id}`
      if (locator.name) return `[name="${locator.name}"]`
      if (locator.className) return `.${locator.className}`
    }

    return locator.toString()
  }
}

export default WebElement
