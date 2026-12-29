import type { Locator, StepConfig, WebElement } from './shared.js'

export type { Locator, WebElement }

type ElementFn<T> = (element: WebElement) => T | Promise<T>
type EachElementFn = (element: WebElement, index: number) => unknown
/** A locator, or WebElements used as they are */
type Target = Locator | WebElement | WebElement[]
type Root = WebElement | WebElement[]

/** Runs the function on the first element and returns its result */
export declare function element<T>(target: Target, fn: ElementFn<T>, stepConfig?: StepConfig): Promise<T>
export declare function element<T>(root: Root, locator: Locator, fn: ElementFn<T>, stepConfig?: StepConfig): Promise<T>
export declare function element<T>(purpose: string, target: Target, fn: ElementFn<T>, stepConfig?: StepConfig): Promise<T>
export declare function element<T>(purpose: string, root: Root, locator: Locator, fn: ElementFn<T>, stepConfig?: StepConfig): Promise<T>
/** Runs the function on each element */
export declare function eachElement(target: Target, fn: EachElementFn): Promise<void>
export declare function eachElement(root: Root, locator: Locator, fn: EachElementFn): Promise<void>
export declare function eachElement(purpose: string, target: Target, fn: EachElementFn): Promise<void>
export declare function eachElement(purpose: string, root: Root, locator: Locator, fn: EachElementFn): Promise<void>
/** Fails if the function returns a falsy value for the first element */
export declare function expectElement(target: Target, fn: ElementFn<any>): Promise<void>
export declare function expectElement(root: Root, locator: Locator, fn: ElementFn<any>): Promise<void>
/** Fails if the function returns a falsy value for all elements */
export declare function expectAnyElement(target: Target, fn: ElementFn<any>): Promise<void>
export declare function expectAnyElement(root: Root, locator: Locator, fn: ElementFn<any>): Promise<void>
/** Fails if the function returns a falsy value for any element */
export declare function expectAllElements(target: Target, fn: ElementFn<any>): Promise<void>
export declare function expectAllElements(root: Root, locator: Locator, fn: ElementFn<any>): Promise<void>

declare const els: {
  element: typeof element
  eachElement: typeof eachElement
  expectElement: typeof expectElement
  expectAnyElement: typeof expectAnyElement
  expectAllElements: typeof expectAllElements
}
export default els
