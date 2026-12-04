import type { Locator, StepConfig, WebElement } from './shared.js'

export type { Locator, WebElement }

type ElementFn<T> = (element: WebElement) => Promise<T>
type EachElementFn = (element: WebElement, index: number) => Promise<any>

/** Runs the async function on the first element of the locator and returns its result */
export declare function element<T>(locator: Locator, fn: ElementFn<T>, stepConfig?: StepConfig): Promise<T>
export declare function element<T>(purpose: string, locator: Locator, fn: ElementFn<T>, stepConfig?: StepConfig): Promise<T>
/** Runs the async function on each element of the locator */
export declare function eachElement(locator: Locator, fn: EachElementFn): Promise<void>
export declare function eachElement(purpose: string, locator: Locator, fn: EachElementFn): Promise<void>
/** Fails if the async function returns a falsy value for the first element of the locator */
export declare function expectElement(locator: Locator, fn: ElementFn<any>): Promise<void>
/** Fails if the async function returns a falsy value for all elements of the locator */
export declare function expectAnyElement(locator: Locator, fn: ElementFn<any>): Promise<void>
/** Fails if the async function returns a falsy value for any element of the locator */
export declare function expectAllElements(locator: Locator, fn: ElementFn<any>): Promise<void>

declare const els: {
  element: typeof element
  eachElement: typeof eachElement
  expectElement: typeof expectElement
  expectAnyElement: typeof expectAnyElement
  expectAllElements: typeof expectAllElements
}
export default els
