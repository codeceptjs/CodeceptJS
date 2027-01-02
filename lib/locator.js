import { sprintf } from 'sprintf-js'
import { xpathLocator } from './utils.js'
import { createRequire } from 'module'

const require = createRequire(import.meta.url)
let cssToXPath

const locatorTypes = ['css', 'by', 'xpath', 'id', 'name', 'fuzzy', 'frame', 'shadow', 'pw', 'role']
/** @class */
class Locator {
  /**
   * @param {CodeceptJS.LocatorOrString} locator
   * @param {string} [defaultType]
   */
  constructor(locator, defaultType = '') {
    this.type = null
    if (!locator) return

    this.output = null

    /**
     * @private
     * @type {boolean}
     */
    this.strict = false

    if (typeof locator === 'object') {
      if (locator.constructor.name === 'Locator') {
        Object.assign(this, locator)
        return
      }

      this.locator = locator
      this.type = Object.keys(locator)[0]
      this.value = locator[this.type]
      this.strict = true

      Locator.filters.forEach(f => f(locator, this))

      return
    }

    // Try to parse JSON strings that look like objects
    if (this.parsedJsonAsString(locator)) {
      return
    }

    this.type = defaultType || 'fuzzy'
    this.output = locator
    this.value = locator

    if (isCSS(locator)) {
      this.type = 'css'
    }
    if (isXPath(locator)) {
      this.type = 'xpath'
    }
    if (isShadow(locator)) {
      this.type = 'shadow'
    }

    Locator.filters.forEach(f => f(locator, this))
  }

  simplify() {
    if (this.isNull()) return null
    switch (this.type) {
      case 'by':
      case 'xpath':
        return this.value
      case 'css':
        return this.value
      case 'id':
        return `#${this.value}`
      case 'name':
        return `[name="${this.value}"]`
      case 'fuzzy':
        return this.value
      case 'shadow':
        return { shadow: this.value }
      case 'pw':
        return { pw: this.value }
      case 'role':
        return `[role="${this.value}"]`
    }
    return this.value
  }

  toStrict() {
    if (!this.type) return null
    return { [this.type]: this.value }
  }

  parsedJsonAsString(locator) {
    if (typeof locator !== 'string') {
      return false
    }

    const trimmed = locator.trim()
    if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) {
      return false
    }

    try {
      const parsed = JSON.parse(trimmed)
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        this.locator = parsed
        this.type = Object.keys(parsed)[0]
        this.value = parsed[this.type]
        this.strict = true

        Locator.filters.forEach(f => f(parsed, this))
        return true
      }
    } catch (e) {
      // continue with normal string processing
    }
    return false
  }

  /**
   * @returns {string}
   */
  toString() {
    if (this.output) return this.output
    if (!this.isRole()) return `{${this.type}: ${this.value}}`
    const fields = Object.entries(this.locator).map(([key, value]) => `${key}: ${value}`)
    return `{${fields.join(', ')}}`
  }

  /**
   * @returns {boolean}
   */
  isFuzzy() {
    return this.type === 'fuzzy'
  }

  /**
   * @returns {boolean}
   */
  isShadow() {
    return this.type === 'shadow'
  }

  /**
   * @returns {boolean}
   */
  isFrame() {
    return this.type === 'frame'
  }

  /**
   * @returns {boolean}
   */
  isCSS() {
    return this.type === 'css'
  }

  /**
   * @returns {boolean}
   */
  isPlaywrightLocator() {
    return this.type === 'pw'
  }

  /**
   * @returns {boolean}
   */
  isRole() {
    return this.type === 'role'
  }

  /**
   * @returns {boolean}
   */
  isNull() {
    return this.type === null
  }

  /**
   * @returns {boolean}
   */
  isXPath() {
    return this.type === 'xpath'
  }

  /**
   * @returns {boolean}
   */
  isCustom() {
    return !!this.type && !locatorTypes.includes(this.type)
  }

  /**
   * @returns {boolean}
   */
  isStrict() {
    return this.strict
  }

  /**
   * @returns {boolean}
   */
  isAccessibilityId() {
    return this.isFuzzy() && this.value[0] === '~'
  }

  /**
   * @returns {boolean}
   */
  isBasic() {
    return this.isCSS() || this.isXPath()
  }

  /**
   * @param {string} [pseudoSelector] CSS to XPath extension pseudo: https://www.npmjs.com/package/csstoxpath?activeTab=explore#extension-pseudos
   * @returns {string}
   */
  toXPath(pseudoSelector = '') {
    const locator = `${this.value}${pseudoSelector}`
    const limitation = [':nth-of-type', ':first-of-type', ':last-of-type', ':nth-last-child', ':nth-last-of-type', ':checked', ':disabled', ':enabled', ':required', ':lang', ':first-child', ':last-child', ':only-child', ':nth-child', ':has']

    if (limitation.some(item => locator.includes(item))) {
      cssToXPath = css => withFormStates(css, selector => withChildFormulas(selector, require('css-to-xpath')))
    } else {
      cssToXPath = require('csstoxpath')
    }

    // filters are appended to the XPath, so a union needs brackets to be filtered as a whole
    if (this.isXPath()) return wrapUnion(this.value)
    if (this.isCSS()) return wrapUnion(withApostrophes(locator, cssToXPath))

    throw new Error("Can't be converted to XPath")
  }

  // DSL
  /**
   * @param {CodeceptJS.LocatorOrString} locator
   * @returns {Locator}
   */
  or(locator) {
    const xpath = `(${xpathLocator.combine([this.toXPath(), new Locator(locator, 'css').toXPath()])})`
    return new Locator({ xpath })
  }

  /**
   * @param {CodeceptJS.LocatorOrString} locator
   * @returns {Locator}
   */
  find(locator) {
    const xpath = this.toXPath()
    return new Locator({ xpath: wrapUnion(joinSubSelectors(locator, `${xpath}//`)) })
  }

  /**
   * @param {CodeceptJS.LocatorOrString} locator
   * @returns {Locator}
   */
  withChild(locator) {
    const xpath = sprintf('%s[%s]', this.toXPath(), joinSubSelectors(locator, './child::'))
    return new Locator({ xpath })
  }

  /**
   * @param {CodeceptJS.LocatorOrString} locator
   * @returns {Locator}
   */
  withDescendant(locator) {
    const xpath = sprintf('%s[%s]', this.toXPath(), joinSubSelectors(locator, './descendant::'))
    return new Locator({ xpath })
  }

  /**
   * @param {number} position
   * @returns {Locator}
   */
  at(position) {
    if (position === 0) {
      throw new Error('0 is not valid element position. XPath expects first element to have index 1')
    }

    let xpathPosition

    if (position > 0) {
      xpathPosition = position.toString()
    } else {
      // -1 points to the last element
      xpathPosition = `last()-${Math.abs(position + 1)}`
    }
    const xpath = sprintf('(%s)[position()=%s]', this.toXPath(), xpathPosition)
    return new Locator({ xpath })
  }

  /**
   * @returns {Locator}
   */
  first() {
    return this.at(1)
  }

  /**
   * @returns {Locator}
   */
  last() {
    return this.at(-1)
  }

  /**
   * Find an element containing a text
   * @param {string} text
   * @returns {Locator}
   */
  withText(text) {
    text = xpathLocator.literal(text)
    const xpath = sprintf('%s[%s]', this.toXPath(), `contains(., ${text})`)
    return new Locator({ xpath })
  }

  /**
   * Find an element with exact text
   * @param {string} text
   * @returns {Locator}
   */
  withTextEquals(text) {
    text = xpathLocator.literal(text)
    const xpath = sprintf('%s[%s]', this.toXPath(), `.= ${text}`)
    return new Locator({ xpath })
  }

  /**
   * @param {Object.<string, string>} attributes
   * @returns {Locator}
   */
  withAttr(attributes) {
    const operands = []
    for (const attr of Object.keys(attributes)) {
      operands.push(`@${attr} = ${xpathLocator.literal(attributes[attr])}`)
    }
    const xpath = sprintf('%s[%s]', this.toXPath(), operands.join(' and '))
    return new Locator({ xpath })
  }

  /**
   * Adds condition: attribute value starts with text
   * (analog of XPATH: [starts-with(@attr,'startValue')] or CSS [attr^='startValue']
   * Example: I.click(locate('a').withAttrStartsWith('href', 'https://')));
   * Works with any attribute: class, href etc.
   * @param {string} attrName
   * @param {string} startsWith
   * @returns {Locator}
   */
  withAttrStartsWith(attrName, startsWith) {
    const xpath = sprintf('%s[%s]', this.toXPath(), `starts-with(@${attrName}, ${xpathLocator.literal(startsWith)})`)
    return new Locator({ xpath })
  }

  /**
   * Adds condition: attribute value ends with text
   * (analog of XPATH: [ends-with(@attr,'endValue')] or CSS [attr$='endValue']
   * Example: I.click(locate('a').withAttrEndsWith('href', '.com')));
   * Works with any attribute: class, href etc.
   * @param {string} attrName
   * @param {string} endsWith
   * @returns {Locator}
   */
  withAttrEndsWith(attrName, endsWith) {
    const literal = xpathLocator.literal(endsWith)
    const xpath = sprintf('%s[%s]', this.toXPath(), `substring(@${attrName}, string-length(@${attrName}) - string-length(${literal}) + 1) = ${literal}`)
    return new Locator({ xpath })
  }

  /**
   * Adds condition: attribute value contains text
   * (analog of XPATH: [contains(@attr,'partOfAttribute')] or CSS [attr*='partOfAttribute']
   * Example: I.click(locate('a').withAttrContains('href', 'google')));
   * Works with any attribute: class, href etc.
   * @param {string} attrName
   * @param {string} partOfAttrValue
   * @returns {Locator}
   */
  withAttrContains(attrName, partOfAttrValue) {
    const xpath = sprintf('%s[%s]', this.toXPath(), `contains(@${attrName}, ${xpathLocator.literal(partOfAttrValue)})`)
    return new Locator({ xpath })
  }

  /**
   * Find an element with all of the provided CSS classes (word-exact match).
   * Accepts variadic class names; all must be present.
   *
   * Example:
   *   locate('button').withClass('btn-primary', 'btn-lg')
   *
   * @param {...string} classes
   * @returns {Locator}
   */
  withClass(...classes) {
    if (!classes.length) return this
    const predicates = classes.map(c => `contains(concat(' ', normalize-space(@class), ' '), ${xpathLocator.literal(` ${c} `)})`)
    const xpath = sprintf('%s[%s]', this.toXPath(), predicates.join(' and '))
    return new Locator({ xpath })
  }

  /**
   * Find an element with none of the provided CSS classes.
   *
   * Example:
   *   locate('tr').withoutClass('deleted')
   *
   * @param {...string} classes
   * @returns {Locator}
   */
  withoutClass(...classes) {
    if (!classes.length) return this
    const predicates = classes.map(c => `not(contains(concat(' ', normalize-space(@class), ' '), ${xpathLocator.literal(` ${c} `)}))`)
    const xpath = sprintf('%s[%s]', this.toXPath(), predicates.join(' and '))
    return new Locator({ xpath })
  }

  /**
   * Find an element that does NOT contain the provided text.
   * @param {string} text
   * @returns {Locator}
   */
  withoutText(text) {
    text = xpathLocator.literal(text)
    const xpath = sprintf('%s[%s]', this.toXPath(), `not(contains(., ${text}))`)
    return new Locator({ xpath })
  }

  /**
   * Find an element that does NOT have any of the provided attribute/value pairs.
   * @param {Object.<string, string>} attributes
   * @returns {Locator}
   */
  withoutAttr(attributes) {
    const operands = []
    for (const attr of Object.keys(attributes)) {
      operands.push(`not(@${attr} = ${xpathLocator.literal(attributes[attr])})`)
    }
    const xpath = sprintf('%s[%s]', this.toXPath(), operands.join(' and '))
    return new Locator({ xpath })
  }

  /**
   * Find an element that has no direct child matching the provided locator.
   * @param {CodeceptJS.LocatorOrString} locator
   * @returns {Locator}
   */
  withoutChild(locator) {
    const xpath = sprintf('%s[not(%s)]', this.toXPath(), joinSubSelectors(locator, './child::'))
    return new Locator({ xpath })
  }

  /**
   * Find an element that has no descendant matching the provided locator.
   *
   * Example:
   *   locate('button').withoutDescendant('svg')
   *
   * @param {CodeceptJS.LocatorOrString} locator
   * @returns {Locator}
   */
  withoutDescendant(locator) {
    const xpath = sprintf('%s[not(%s)]', this.toXPath(), joinSubSelectors(locator, './descendant::'))
    return new Locator({ xpath })
  }

  /**
   * Append a raw XPath predicate. Escape hatch for expressions not covered by the DSL.
   * Argument is inserted as-is inside `[ ]`; quoting/escaping is the caller's responsibility.
   *
   * Example:
   *   locate('input').and('@type="text" or @type="email"')
   *
   * @param {string} xpathExpression
   * @returns {Locator}
   */
  and(xpathExpression) {
    const xpath = sprintf('%s[%s]', this.toXPath(), xpathExpression)
    return new Locator({ xpath })
  }

  /**
   * Append a negated raw XPath predicate: `[not(expr)]`.
   *
   * Example:
   *   locate('button').andNot('.//svg')   // button without a descendant svg
   *
   * @param {string} xpathExpression
   * @returns {Locator}
   */
  andNot(xpathExpression) {
    const xpath = sprintf('%s[not(%s)]', this.toXPath(), xpathExpression)
    return new Locator({ xpath })
  }

  /**
   * @param {String} text
   * @returns {Locator}
   * @deprecated Use {@link Locator#withClass} for word-exact class matching, or {@link Locator#withAttrContains} for substring matching.
   */
  withClassAttr(text) {
    const xpath = sprintf('%s[%s]', this.toXPath(), `contains(@class, '${text}')`)
    return new Locator({ xpath })
  }

  /**
   * @param {string} output
   * @returns {Locator}
   */
  as(output) {
    this.output = output
    return this
  }

  /**
   * @param {CodeceptJS.LocatorOrString} locator
   * @returns {Locator}
   */
  inside(locator) {
    const xpath = sprintf('%s[%s]', this.toXPath(), joinSubSelectors(locator, 'ancestor::', readBackwards))
    return new Locator({ xpath })
  }

  /**
   * @param {CodeceptJS.LocatorOrString} locator
   * @returns {Locator}
   */
  after(locator) {
    const xpath = sprintf('%s[%s]', this.toXPath(), joinSubSelectors(locator, 'preceding-sibling::', readBackwards))
    return new Locator({ xpath })
  }

  /**
   * @param {CodeceptJS.LocatorOrString} locator
   * @returns {Locator}
   */
  before(locator) {
    const xpath = sprintf('%s[%s]', this.toXPath(), joinSubSelectors(locator, 'following-sibling::', readBackwards))
    return new Locator({ xpath })
  }
}

/**
 * @param {CodeceptJS.LocatorOrString} [locator]
 * @returns {Locator}
 */
Locator.build = locator => {
  if (!locator) return new Locator({ xpath: '//*' })
  return new Locator(locator, 'css')
}

/**
 * Filters to modify locators
 * @type {Array<function(CodeceptJS.LocatorOrString, Locator): void>}
 */
Locator.filters = []

/**
 * Appends new `Locator` filter to an `Locator.filters` array, and returns the new length of the array.
 * @param {function(CodeceptJS.LocatorOrString, Locator): void} fn
 * @returns {number}
 */
Locator.addFilter = fn => Locator.filters.push(fn)

Locator.clickable = {
  /**
   * @param {string} literal
   * @returns {string}
   */
  narrow: literal =>
    xpathLocator.combine([
      `.//a[normalize-space(.)=${literal}]`,
      `.//button[normalize-space(.)=${literal}]`,
      `.//a/img[normalize-space(@alt)=${literal}]/ancestor::a`,
      `.//input[./@type = 'submit' or ./@type = 'image' or ./@type = 'button'][normalize-space(@value)=${literal}]`,
    ]),

  /**
   * @param {string} literal
   * @returns {string}
   */
  wide: literal =>
    xpathLocator.combine([
      `.//a[./@href][((contains(normalize-space(string(.)), ${literal})) or .//img[contains(./@alt, ${literal})])]`,
      `.//input[./@type = 'submit' or ./@type = 'image' or ./@type = 'button'][contains(./@value, ${literal})]`,
      `.//input[./@type = 'image'][contains(./@alt, ${literal})]`,
      `.//button[contains(normalize-space(string(.)), ${literal})]`,
      `.//label[contains(normalize-space(string(.)), ${literal})]`,
      `.//input[./@type = 'submit' or ./@type = 'image' or ./@type = 'button'][./@name = ${literal}]`,
      `.//button[./@name = ${literal}]`,
      `.//*[@aria-label = ${literal}]`,
      `.//*[@title = ${literal}]`,
      `.//*[@aria-labelledby][@aria-labelledby = //*[@id][normalize-space(string(.)) = ${literal}]/@id]`,
      `.//*[@role='button'][normalize-space(.)=${literal}]`,
      `.//*[@role='tab' or @role='link' or @role='menuitem' or @role='menuitemcheckbox' or @role='menuitemradio' or @role='option' or @role='treeitem'][contains(normalize-space(string(.)), ${literal})]`,
    ]),

  /**
   * @param {string} literal
   * @returns {string}
   */
  self: literal => {
    // Narrowest-match: prefer the deepest descendant whose string-value contains the literal.
    // Falling back to `self` without the `not(descendant...)` guard would match a container
    // whose concatenated text happens to include the literal (e.g. a <ul role="tablist"> whose
    // tab labels all sit in its string-value) and click the container itself.
    const narrowest = `contains(normalize-space(string(.)), ${literal}) and not(.//*[contains(normalize-space(string(.)), ${literal})])`
    return xpathLocator.combine([
      `.//*[${narrowest}]`,
      `./self::*[${narrowest} or contains(normalize-space(@value), ${literal})]`,
    ])
  },
}

Locator.field = {
  /**
   * @param {string} literal
   * @returns {string}
   */
  labelEquals: literal =>
    xpathLocator.combine([
      `.//*[self::input | self::textarea | self::select][not(./@type = 'submit' or ./@type = 'image' or ./@type = 'hidden')][((./@name = ${literal}) or ./@id = //label[@for][normalize-space(string(.)) = ${literal}]/@for or ./@placeholder = ${literal})]`,
      `.//label[normalize-space(string(.)) = ${literal}]//.//*[self::input | self::textarea | self::select][not(./@type = 'submit' or ./@type = 'image' or ./@type = 'hidden')]`,
    ]),

  /**
   * @param {string} literal
   * @returns {string}
   */
  labelContains: literal =>
    xpathLocator.combine([
      `.//*[self::input | self::textarea | self::select][not(./@type = 'submit' or ./@type = 'image' or ./@type = 'hidden')][(((./@name = ${literal}) or ./@id = //label[@for][contains(normalize-space(string(.)), ${literal})]/@for) or ./@placeholder = ${literal})]`,
      `.//label[contains(normalize-space(string(.)), ${literal})]//.//*[self::input | self::textarea | self::select][not(./@type = 'submit' or ./@type = 'image' or ./@type = 'hidden')]`,
      `.//*[@aria-label = ${literal}]`,
      `.//*[@title = ${literal}]`,
      `.//*[@aria-labelledby][@aria-labelledby = //*[@id][normalize-space(string(.)) = ${literal}]/@id]`,
    ]),

  /**
   * @param {string} literal
   * @returns {string}
   */
  byName: literal => `.//*[self::input | self::textarea | self::select][@name = ${literal}]`,

  /**
   * @param {string} literal
   * @returns {string}
   */
  byText: literal =>
    xpathLocator.combine([
      `.//*[self::input | self::textarea | self::select][not(./@type = 'submit' or ./@type = 'image' or ./@type = 'hidden')][(((./@name = ${literal}) or ./@id = //label[@for][contains(normalize-space(string(.)), ${literal})]/@for) or ./@placeholder = ${literal})]`,
      `.//label[contains(normalize-space(string(.)), ${literal})]//.//*[self::input | self::textarea | self::select][not(./@type = 'submit' or ./@type = 'image' or ./@type = 'hidden')]`,
    ]),
}

const checkable = `self::input[@type = 'checkbox' or @type = 'radio'] or @role = 'checkbox' or @role = 'radio' or @role = 'switch'`
const visibleCheckable = `.//*[${checkable}][not(@aria-hidden = 'true')]`

Locator.checkable = {
  /**
   * @param {string} literal
   * @returns {string}
   */
  byText: literal =>
    xpathLocator.combine([
      `${visibleCheckable}[(@id = //label[@for][contains(normalize-space(string(.)), ${literal})]/@for) or @placeholder = ${literal}]`,
      `.//label[contains(normalize-space(string(.)), ${literal})]//*[${checkable}][not(@aria-hidden = 'true')]`,
      `${visibleCheckable}[@aria-labelledby = //*[@id][contains(normalize-space(string(.)), ${literal})]/@id]`,
      `${visibleCheckable}[@aria-label = ${literal}]`,
    ]),

  /**
   * @param {string} literal
   * @returns {string}
   */
  byName: literal => `.//input[@type = 'checkbox' or @type = 'radio'][@name = ${literal}]`,
}

Locator.select = {
  /**
   * @param {string} opt
   * @returns {string}
   */
  byVisibleText: opt => {
    const normalized = `[normalize-space(.) = ${opt.trim()}]`
    return `./option${normalized}|./optgroup/option${normalized}`
  },

  /**
   * @param {string} opt
   * @returns {string}
   */
  byValue: opt => {
    const normalized = `[normalize-space(@value) = ${opt.trim()}]`
    return `./option${normalized}|./optgroup/option${normalized}`
  },
}

export default Locator

/**
 * @private
 * Checks if `locator` is CSS locator
 * @param {string} locator
 *
 * @returns {boolean}
 */
function isCSS(locator) {
  return locator[0] === '#' || locator[0] === '.' || locator[0] === '['
}

/**
 * @private
 * Checks if `locator` is XPath locator
 * @param {string} locator
 *
 * @returns {boolean}
 */
function isXPath(locator) {
  const trimmed = locator.replace(/^\(+/, '').substr(0, 2)
  return trimmed === '//' || trimmed === './'
}

/**
 * @private
 * **Experimental!** Works for WebDriver helper only
 *
 * Checks if `locator` is shadow locator.
 *
 * Shadow locators are
 * `{ shadow: ['my-app', 'recipe-hello', 'button'] }`
 *
 * @param {{shadow: string[]}} locator
 *
 * @returns {boolean}
 */
function isShadow(locator) {
  const hasShadowProperty = locator.shadow !== undefined && Object.keys(locator).length === 1
  return hasShadowProperty
}

/**
 * @private
 * Checks if xpath starts with `(`
 * @param {string} xpath
 * @returns {boolean}
 */
function isXPathStartingWithRoundBrackets(xpath) {
  return isXPath(xpath) && xpath[0] === '('
}

/**
 * @private
 * Removes `./` and `.//` symbols from xpath's start
 * @param {string} xpath
 * @returns {string}
 */
function removePrefix(xpath) {
  return xpath.replace(/^(\.|\/)+/, '')
}

/**
 * @private
 * csstoxpath puts a value into single quotes without a check for `'` in it.
 * `'` is passed to it as another character, and the values with it are quoted again in the result.
 * @param {string} css
 * @param {function(string): string} convert
 * @returns {string}
 */
function withApostrophes(css, convert) {
  const apostrophe = '\uE000'
  const selector = css.replace(/"(\\.|[^"\\])*"|'(\\.|[^'\\])*'/g, quoted => quoted[0] + quoted.slice(1, -1).replace(/\\?'/g, apostrophe) + quoted[0])
  return convert(selector)
    .replace(/'[^']*'/g, literal => (literal.includes(apostrophe) ? xpathLocator.literal(literal.slice(1, -1).replaceAll(apostrophe, "'")) : literal))
    .replaceAll(apostrophe, "'")
}

const disabledFieldsets = 'count(ancestor::fieldset[@disabled]) > count(ancestor::legend[not(preceding-sibling::legend)]/parent::fieldset[@disabled])'
const disabled = `@disabled or (self::option and parent::optgroup[@disabled]) or (not(self::option or self::optgroup) and ${disabledFieldsets})`
const formStates = {
  disabled: `(self::button or self::input or self::select or self::textarea or self::option or self::optgroup or self::fieldset) and (${disabled})`,
  enabled: `(self::button or self::input or self::select or self::textarea or self::option or self::optgroup or self::fieldset) and not(${disabled})`,
  required: '(self::input or self::select or self::textarea) and @required',
}

/**
 * @private
 * css-to-xpath doesn't know `:disabled`, `:enabled` and `:required`.
 * They are passed to it as attributes, and their conditions are put into the result.
 * `:checked` is not here, as XPath can't read if a checkbox is checked now.
 * @param {string} css
 * @param {function(string): string} convert
 * @returns {string}
 */
function withFormStates(css, convert) {
  const selector = css.replace(/("[^"]*"|'[^']*')|:(disabled|enabled|required)(?![\w-])/g, (match, quoted, state) => quoted || `[codecept-${state}]`)
  return convert(selector).replace(/\.\/@codecept-(disabled|enabled|required)/g, (match, state) => `(${formStates[state]})`)
}

/**
 * @private
 * css-to-xpath knows only a number in `:nth-child()` and `:nth-last-child()`.
 * `odd`, `even` and `2n+1` are passed to it as big numbers, and their conditions are put into the result.
 * @param {string} css
 * @param {function(string): string} convert
 * @returns {string}
 */
function withChildFormulas(css, convert) {
  const firstId = 1e9
  const formulas = []

  const selector = css.replace(/:nth-(last-)?child\(\s*(?:(odd|even)|([+-]?\d*)n(?:\s*([+-])\s*(\d+))?)\s*\)/gi, (match, last = '', keyword, step, sign = '', offset = '0') => {
    if (keyword) {
      formulas.push({ step: 2, offset: keyword.toLowerCase() === 'odd' ? 1 : 0 })
    } else {
      formulas.push({ step: /\d/.test(step) ? Number(step) : Number(`${step}1`), offset: Number(sign + offset) })
    }
    return `:nth-${last}child(${firstId + formulas.length})`
  })

  return convert(selector).replace(/(count\((?:preceding|following)-sibling::\*\)) = (\d+)/g, (match, siblings, id) => {
    // css-to-xpath subtracts 1 from the number
    const formula = formulas[id - firstId]
    if (!formula) return match
    const { step } = formula
    // siblings are counted from 0, children in CSS from 1
    const first = formula.offset - 1
    if (step === 0) return `${siblings} = ${first}`
    return `(${siblings} ${step > 0 ? '>=' : '<='} ${first} and (${siblings} - ${first}) mod ${Math.abs(step)} = 0)`
  })
}

/**
 * @private
 * check if the locator is a role locator
 * @param {{role: string}} locator
 * @returns {boolean}
 */
function isRoleLocator(locator) {
  return locator.role !== undefined && typeof locator.role === 'string' && Object.keys(locator).length >= 1
}

/**
 * @private
 * Splits an XPath by the separators which are not inside of brackets or quotes
 * @param {string} xpath
 * @param {string} separator
 * @returns {string[]}
 */
function splitXPath(xpath, separator) {
  const parts = ['']
  let depth = 0
  let quote = null
  for (const char of xpath) {
    if (quote) {
      if (char === quote) quote = null
    } else if (char === '"' || char === "'") {
      quote = char
    } else if (char === '(' || char === '[') {
      depth++
    } else if (char === ')' || char === ']') {
      depth--
      // not balanced, e.g. a slice of `(//a | //b)/parent::node()`
      if (depth < 0) return [xpath]
    } else if (char === separator && depth === 0) {
      parts.push('')
      continue
    }
    parts[parts.length - 1] += char
  }
  return parts.map(part => part.trim())
}

/**
 * @private
 * @param {string} xpath
 * @returns {string}
 */
function wrapUnion(xpath) {
  return splitXPath(xpath, '|').length > 1 ? `(${xpath})` : xpath
}

/**
 * @private
 * Lists the alternatives of `(//a | //b)`, any other XPath is returned as the only item
 * @param {string} xpath
 * @returns {string[]}
 */
function unionParts(xpath) {
  if (!xpath.startsWith('(') || !xpath.endsWith(')')) return [xpath]
  const parts = splitXPath(xpath.slice(1, -1), '|')
  return parts.length > 1 ? parts.flatMap(unionParts) : [xpath]
}

/**
 * @private
 * Puts the prefix before each alternative of a locator, as XPath has no `//table//(td | th)`
 * @param {CodeceptJS.LocatorOrString} locator
 * @param {string} prefix
 * @param {function(string): string} [convert]
 * @returns {string}
 */
function joinSubSelectors(locator, prefix, convert = path => path) {
  const parts = unionParts(new Locator(locator, 'css').toXPath())
  if (parts.some(isXPathStartingWithRoundBrackets)) {
    throw new Error('XPath with round brackets is not possible here! ' + 'May be a nested locator with at() last() or first() causes this error.')
  }
  return xpathLocator.combine(parts.map(part => prefix + convert(removePrefix(part))))
}

/**
 * @private
 * Turns `form//div` into `div[ancestor::form]`, so that an axis can be put before the element which is searched for.
 * Only for paths of `/` and `//`. A path with a position, a number or another axis is not changed.
 * @param {string} path
 * @returns {string}
 */
function readBackwards(path) {
  const steps = splitXPath(path, '/')
  const isPlain = steps.every(step => /^([\w*-]+(\[.*)?)?$/s.test(step))
  if (!isPlain || /::|\b(position|last|count|sum|number|round|floor|ceiling|string-length)\(|\[[\s(]*\d/.test(path)) return path

  // an empty step stands for `//`
  return steps.reduce((previous, step, i) => (step ? `${step}[${steps[i - 1] ? 'parent' : 'ancestor'}::${previous}]` : previous))
}
