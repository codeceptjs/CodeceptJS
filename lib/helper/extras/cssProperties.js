import { equals } from '../../assert/equal.js'
import { isColorProperty, convertColorToRGBA } from '../../colorUtils.js'
import Locator from '../../locator.js'
import { chunkArray, convertCssPropertiesToCamelCase } from '../../utils.js'

/**
 * Asserts that every element that `locator` finds has the CSS properties.
 * The Playwright, Puppeteer and WebDriver helpers share it for `seeCssPropertiesOnElements`.
 *
 * @param {object} helper the helper that found the elements, with `grabCssPropertyFromAll`
 * @param {CodeceptJS.LocatorOrString} locator the locator of the elements
 * @param {number} elemAmount how many elements the locator finds
 * @param {object} cssProperties the expected CSS properties
 */
export async function assertCssPropertiesOnElements(helper, locator, elemAmount, cssProperties) {
  const cssPropertiesCamelCase = convertCssPropertiesToCamelCase(cssProperties)
  let props = []

  // grabCssPropertyFrom answers for the first element only, so read each property from every element
  const propNames = Object.keys(cssProperties)
  const valuesOfEachProp = []
  for (const prop of propNames) {
    valuesOfEachProp.push(await helper.grabCssPropertyFromAll(locator, prop))
  }
  for (let i = 0; i < elemAmount; i++) {
    propNames.forEach((prop, j) => {
      const cssProp = valuesOfEachProp[j][i]
      if (isColorProperty(prop)) {
        props.push(convertColorToRGBA(cssProp))
      } else {
        props.push(cssProp)
      }
    })
  }

  const values = Object.keys(cssPropertiesCamelCase).map(key => cssPropertiesCamelCase[key])
  if (!Array.isArray(props)) props = [props]
  let chunked = chunkArray(props, values.length)
  chunked = chunked.filter(val => {
    for (let i = 0; i < val.length; ++i) {
      if (val[i] != values[i]) return false
    }
    return true
  })
  return equals(`all elements (${new Locator(locator)}) to have CSS property ${JSON.stringify(cssProperties)}`).assert(chunked.length, elemAmount)
}
