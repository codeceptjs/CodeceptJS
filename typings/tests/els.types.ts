import { expectAssignable, expectError, expectType } from 'tsd'
import els, { eachElement, element, expectAllElements, expectAnyElement, expectElement, type WebElement } from 'codeceptjs/els'
import step from 'codeceptjs/steps'

expectType<Promise<string>>(element('h1', async el => el.getText()))
expectType<Promise<boolean>>(element('check the button', '.button', async el => el.isEnabled()))
expectType<Promise<string>>(element({ css: 'h1' }, async el => el.getText(), step.timeout(5)))
expectType<Promise<void>>(
  eachElement('li', async (el, index) => {
    expectType<number>(index)
  }),
)
expectType<Promise<void>>(eachElement('click each item', 'li', async el => el.click()))
expectType<Promise<void>>(expectElement('h1', async el => el.isVisible()))
expectType<Promise<void>>(expectAnyElement('li', async el => el.isVisible()))
expectType<Promise<void>>(expectAllElements('li', async el => el.isVisible()))
expectType<Promise<string>>(els.element('h1', async el => el.getText()))

// functions without async
expectType<Promise<string>>(element('h1', el => el.getText()))
expectType<Promise<number>>(element('count the items', 'li', () => 3))
expectType<Promise<void>>(eachElement('li', () => {}))
expectType<Promise<void>>(expectElement('h1', () => true))
expectType<Promise<void>>(expectAnyElement('li', () => true))
expectType<Promise<void>>(expectAllElements('li', () => true))

expectError(element('h1', (el: string) => Promise.resolve(el)))
expectError(element('h1', async el => el.getText(), 'not a step config'))

// the element of the helpers and of els are interchangeable
declare const helperElement: CodeceptJS.WebElement
declare const elsElement: WebElement
expectAssignable<WebElement>(helperElement)
expectAssignable<CodeceptJS.WebElement>(elsElement)

// elements instead of a locator, or a root element and a locator
expectType<Promise<string>>(element(elsElement, el => el.getText()))
expectType<Promise<void>>(eachElement([elsElement, elsElement], async el => el.click()))
expectType<Promise<void>>(expectElement(elsElement, async el => el.isVisible()))
expectType<Promise<void>>(expectAnyElement(elsElement, 'button', async el => /close/i.test(await el.getText())))
expectType<Promise<void>>(expectAllElements([elsElement], { css: 'td' }, () => true))
expectType<Promise<string>>(element('read the title', elsElement, 'h2', el => el.getText()))
