// Types of the subpath modules (codeceptjs/els, codeceptjs/effects, ...). They do not use the global
// types of index.d.ts, so an import of a subpath module is typed without them.

/** CSS or XPath string, or a locator object like `{ css: 'button' }`, `{ role: 'button' }` or `locate('button')` */
export type Locator = string | object

/** Options of a step, see `step.opts()` of `codeceptjs/steps` */
export type StepOptions = {
  elementIndex?: number | 'first' | 'last'
  exact?: boolean
  strictMode?: boolean
  ignoreCase?: boolean
  visibleLocator?: boolean
}

/** Configuration of a step, passed as its last argument */
export interface StepConfig {
  config: any
  opts(opts: StepOptions): StepConfig
  timeout(timeout: number): StepConfig
  retry(retry: number): StepConfig
  customMessage(message: string): StepConfig
}

/** Element of a helper (Playwright, WebDriver, Puppeteer) with the same API for all helpers */
export interface WebElement {
  /** Playwright or Puppeteer ElementHandle, or WebdriverIO element */
  getNativeElement(): any
  getHelper(): any
  getText(): Promise<string>
  getAttribute(name: string): Promise<string | null>
  getProperty(name: string): Promise<any>
  getInnerHTML(): Promise<string>
  /** Value of an input element */
  getValue(): Promise<string>
  isVisible(): Promise<boolean>
  isEnabled(): Promise<boolean>
  exists(): Promise<boolean>
  /** Bounding box with x, y, width and height */
  getBoundingBox(): Promise<object>
  click(options?: any): Promise<void>
  type(text: string, options?: any): Promise<void>
  /** Runs the function in the browser, it gets the element and the additional arguments */
  evaluate(fn: (...params: any[]) => any, ...args: any[]): Promise<any>
  focus(): Promise<void>
  /** Types with the keyboard into the focused element, also into contenteditable elements */
  typeText(text: string, options?: any): Promise<void>
  /** Selects all content of the focused field and deletes it with the keyboard */
  selectAllAndDelete(): Promise<void>
  /** Runs the function with the body of this iframe element */
  inIframe(fn: (element: WebElement) => Promise<any>): Promise<any>
  /** First child element of the locator, or null */
  $(locator: Locator): Promise<WebElement | null>
  /** All child elements of the locator */
  $$(locator: Locator): Promise<WebElement[]>
  /** Text, simplified HTML, visibility, enabled state and some attributes of the element */
  describe(opts?: { maxHtmlLength?: number; attrs?: string[] }): Promise<{
    text: string | undefined
    html: string | undefined
    visible: boolean | undefined
    enabled: boolean | undefined
    attrs: object | undefined
  }>
  /** Stores describe() data on the element as text, html, attrs, visible, enabled */
  preload(): Promise<WebElement>
  /** Drops the native element; preloaded data stays */
  detach(): WebElement
  /** True once describe() data has been stored on the element */
  preloaded?: boolean
  /** True once the native element has been dropped */
  detached?: boolean
  /** Text of the element, set by preload() */
  text?: string
  /** Simplified HTML of the element, set by preload() */
  html?: string
  /** Attributes of the element, set by preload() */
  attrs?: object
  /** Visibility of the element, set by preload() */
  visible?: boolean
  /** Enabled state of the element, set by preload() */
  enabled?: boolean
}
