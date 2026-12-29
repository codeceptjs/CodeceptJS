// Project: https://github.com/codeception/codeceptjs/
/// <reference path="./types.d.ts" />
/// <reference path="../lib/mocha/types.d.ts" />
/// <reference path="./promiseBasedTypes.d.ts" />
/// <reference types="webdriverio" />
/// <reference path="./Mocha.d.ts" />
/// <reference types="playwright-core" />

declare namespace CodeceptJS {
  type WithTranslation<T> = T & import('./utils.js').Translate<T, Translation.Actions>

  type Cookie = {
    name: string
    value: string | boolean
    domain?: string
    path?: string
  }

  type RetryConfig = {
    /** Filter tests by string or regexp pattern */
    grep?: string | RegExp
    /** Number of times to repeat scenarios of a Feature */
    Feature?: number
    /** Number of times to repeat scenarios */
    Scenario?: number
    /** Number of times to repeat Before hook */
    Before?: number
    /** Number of times to repeat After hook */
    After?: number
    /** Number of times to repeat BeforeSuite hook */
    BeforeSuite?: number
    /** Number of times to repeat AfterSuite hook */
    AfterSuite?: number
  }

  type TimeoutConfig = {
    /** Filter tests by string or regexp pattern */
    grep: string | RegExp
    /** Set timeout for a scenarios of a Feature */
    Feature: number
    /** Set timeout for scenarios */
    Scenario: number
  }

  type AiPrompt = {
    role: string
    content: string
  }

  type AiConfig = {
    /** request function to send prompts to AI provider */
    request: (messages: any) => Promise<string>

    /** custom prompts */
    prompts?: {
      /** Returns prompt to write CodeceptJS steps inside pause mode  */
      writeStep?: (html: string, input: string) => Array<AiPrompt>
      /** Returns prompt to heal step when test fails on CI if healing is on  */
      healStep?: (html: string, object) => Array<AiPrompt>
      /** Returns prompt to generate page object inside pause mode  */
      generatePageObject?: (html: string, extraPrompt?: string, rootLocator?: string) => Array<AiPrompt>
    }

    /** max tokens to use */
    maxTokens?: number

    /** configuration for processing HTML for GPT */
    html?: {
      /** max size of HTML to be sent to OpenAI to avoid token limit */
      maxLength?: number
      /** should HTML be changed by removing non-interactive elements */
      simplify?: boolean
      /** should HTML be minified before sending */
      minify?: boolean
      interactiveElements?: Array<string>
      textElements?: Array<string>
      allowedAttrs?: Array<string>
      allowedRoles?: Array<string>
    }
  }

  type WebServerConfig = {
    /** Shell command that starts the application, e.g. `npm run start` */
    command: string
    /** URL polled with GET until it responds; any HTTP status counts as ready */
    url: string
    /** Set to `false` to skip starting the server. Defaults to `true` */
    enabled?: boolean
    /** Milliseconds to wait for `url` to respond. Defaults to `60000` */
    timeout?: number
    /** Working directory for the command, relative to the config directory */
    cwd?: string
    /** Extra environment variables for the command */
    env?: Record<string, string>
  }

  type MainConfig = {
    /** Pattern to locate CodeceptJS tests.
     * Allows to enter glob pattern or an Array<string> of patterns to match tests / test file names.
     *
     * For tests in JavaScript:
     *
     * ```js
     * tests: 'tests/**.test.js'
     * ```
     * For tests in TypeScript:
     *
     * ```js
     * tests: 'tests/**.test.ts'
     * ```
     */
    tests: string | string[]
    /**
     * Where to store failure screenshots, artifacts, etc
     *
     * ```js
     * output: './output'
     * ```
     */
    output: string
    /**
     * empty output folder for next run
     *
     * ```js
     * emptyOutputFolder: true
     * ```
     */
    emptyOutputFolder?: boolean
    /**
     * mask sensitive data in output logs
     *
     * ```js
     * maskSensitiveData: true
     * ```
     */
    maskSensitiveData?: boolean
    /**
     * Pattern to filter tests by name.
     * This option is useful if you plan to use multiple configs for different environments.
     *
     * To execute only tests with @firefox tag
     *
     * ```js
     * grep: '@firefox'
     * ```
     */
    grep?: string
    /**
     * Pattern for tests that must not run in parallel.
     * In `run-workers` matching tests run one by one after all parallel workers finish.
     *
     * ```js
     * serial: '@serial'
     * ```
     */
    serial?: string | RegExp
    /**
     * Enable and configure helpers:
     *
     * ```js
     * helpers: {
     *   Playwright: {
     *     url: 'https://mysite.com',
     *     browser: 'firefox'
     *   }
     * }
     * ```
     */
    helpers?: {
      /**
       * Run web tests controlling browsers via Playwright engine.
       *
       * https://codecept.io/helpers/playwright
       *
       * Available commands:
       * ```js
       * I.amOnPage('/');
       * I.click('Open');
       * I.see('Welcome');
       * ```
       */
      Playwright?: PlaywrightConfig
      /**
       * Run web tests controlling browsers via Puppeteer engine.
       *
       * https://codecept.io/helpers/puppeteer
       *
       * Available commands:
       * ```js
       * I.amOnPage('/');
       * I.click('Open');
       * I.see('Welcome');
       * ```
       */
      Puppeteer?: PuppeteerConfig

      /**
       * Run web tests controlling browsers via WebDriver engine.
       *
       * Available commands:
       * ```js
       * I.amOnPage('/');
       * I.click('Open');
       * I.see('Welcome');
       * ```
       *
       * https://codecept.io/helpers/webdriver
       */
      WebDriver?: WebDriverConfig
      /**
       * Execute REST API requests for API testing or to assist web testing.
       *
       * https://codecept.io/helpers/REST
       *
       * Available commands:
       * ```js
       * I.sendGetRequest('/');
       * ```
       */
      REST?: RESTConfig

      /**
       * Use JSON assertions for API testing.
       * Can be paired with REST or GraphQL helpers.
       *
       * https://codecept.io/helpers/JSONResponse
       *
       * Available commands:
       * ```js
       * I.seeResponseContainsJson({ user: { email: 'jon@doe.com' } });
       * ```
       */
      JSONResponse?: any

      /**
       * Check, wait for, send and mock HTTP requests of the page.
       * Works with any browser helper.
       *
       * https://codecept.io/helpers/browser-request
       *
       * Available commands:
       * ```js
       * I.seeRequest('POST', '/api/settings');
       * I.waitForResponse('/api/user', 200);
       * I.mockRequest('GET', '/api/users', [{ name: 'jon' }]);
       * ```
       */
      BrowserRequest?: { timeout?: number; helper?: string }

      [key: string]: any
    }
    /**
     * Enable CodeceptJS plugins.
     *
     * https://codecept.io/plugins/
     *
     * Plugins listen to test events and extend functionality of CodeceptJS.
     *
     * Example:
     *
     * ```js
     * plugins: {
     *   autoDelay: {
     *     enabled: true
     *   }
      }
     * ```
     */
    plugins?: any
    /**
     * Include page objects to access them via dependency injection
     *
     * ```js
     * I: "./custom_steps.js",
     * loginPage: "./pages/Login.js",
     * User: "./pages/User.js",
     * ```
     * Configured modules can be injected by name in a Scenario:
     *
     * ```js
     * Scenario('test', { I, loginPage, User })
     * ```
     */
    include?: any
    /**
     * Set default tests timeout in seconds.
     * Tests will be killed on no response after timeout.
     *
     * ```js
     * timeout: 20,
     * ```
     *
     * Can be customized to use different timeouts for a subset of tests:
     *
     * ```js
     * timeout: [
     *    10,
     *    {
     *      grep: '@slow',
     *      Scenario: 20
     *    }
     * ]
     * ```
     */
    timeout?: number | Array<TimeoutConfig> | TimeoutConfig

    /**
     * Configure retry strategy for tests
     *
     * To retry all tests 3 times:
     *
     * ```js
     * retry: 3
     * ```
     *
     * To retry only Before hook 3 times:
     *
     * ```js
     * retry: {
     *    Before: 3
     * }
     * ```
     *
     * To retry tests marked as flaky 3 times, other 1 time:
     *
     * ```js
     * retry: [
     *   {
     *     Scenario: 1,
     *     Before: 1
     *   },
     *   {
     *     grep: '@flaky',
     *     Scenario: 3
     *     Before: 3
     *   }
     * ]
     * ```
     */
    retry?: number | Array<RetryConfig> | RetryConfig

    /** Disable registering global functions (Before, Scenario, etc). Not recommended */
    noGlobals?: boolean
    /**
     * [Mocha test runner options](https://mochajs.org/#configuring-mocha-nodejs), additional [reporters](https://codecept.io/reports/#xml) can be configured here.
     *
     * Example:
     *
     * ```js
     * mocha: {
     *   "mocha-junit-reporter": {
     *      stdout: "./output/console.log",
     *      options: {
     *        mochaFile: "./output/result.xml",
     *        attachments: true //add screenshot for a failed test
     *      }
     *   }
     * }
     * ```
     */
    mocha?: any
    /**
     * [Execute code before](https://codecept.io/bootstrap/) tests are run.
     *
     * Can be either JS module file or async function:
     *
     * ```js
     * bootstrap: async () => server.launch(),
     * ```
     * or
     * ```js
     * bootstrap: 'bootstrap.js',
     * ```
     */
    bootstrap?: (() => Promise<void>) | boolean | string
    /**
     * [Execute code after tests](https://codecept.io/bootstrap/) finished.
     *
     * Can be either JS module file or async function:
     *
     * ```js
     * teardown: async () => server.stop(),
     * ```
     * or
     * ```js
     * teardown: 'teardown.js',
     * ```
     */
    teardown?: (() => Promise<void>) | boolean | string
    /**
     * [Execute code before launching tests in parallel mode](https://codecept.io/bootstrap/#bootstrapall-teardownall)
     *
     */
    bootstrapAll?: (() => Promise<void>) | boolean | string
    /**
     * [Execute JS code after finishing tests in parallel mode](https://codecept.io/bootstrap/#bootstrapall-teardownall)
     */
    teardownAll?: (() => Promise<void>) | boolean | string
    /**
     * [Start the application under test](https://codecept.io/configuration/#web-server) before tests run and stop it after.
     *
     * ```js
     * webServer: {
     *   command: 'npm run start',
     *   url: 'http://localhost:3000',
     * }
     * ```
     */
    webServer?: WebServerConfig | WebServerConfig[]

    /** Enable [localized test commands](https://codecept.io/translation/) */
    translation?: string

    /** Additional vocabularies for [localication](https://codecept.io/translation/) */
    vocabularies?: Array<string>

    /**
     * [Require additional JS modules](https://codecept.io/configuration/#require)
     *
     * Example:
     * ```
     * require: ["should"]
     * ```
     */
    require?: Array<string>

    /**
     * Enable [BDD features](https://codecept.io/bdd/#configuration).
     *
     * Sample configuration:
     * ```js
     * gherkin: {
     *   features: "./features/*.feature",
     *   steps: ["./step_definitions/steps.js"]
     * }
     * ```
     */
    gherkin?: {
      /** load feature files by pattern. Multiple patterns can be specified as array */
      features: string | Array<string>
      /** load step definitions from JS files */
      steps: string | Array<string>
    }

    /**
     * [AI](https://codecept.io/ai/) features configuration.
     */
    ai?: AiConfig

    /**
     * Enable full promise-based helper methods for [TypeScript](https://codecept.io/typescript/) project.
     * If true, all helper methods are typed as asynchronous;
     * Otherwise, it remains as it works in versions prior to 3.3.6
     */
    fullPromiseBased?: boolean

    [key: string]: any
  }

  type MockRequest = {
    method: 'GET' | 'PUT' | 'POST' | 'PATCH' | 'DELETE' | string
    path: string
    queryParams?: object
  }

  type MockResponse = {
    status: number
    body?: object
  }

  type MockInteraction = {
    request: MockRequest
    response: MockResponse
  }

  interface PageScrollPosition {
    x: number
    y: number
  }

  // position and size of an element, the result of grabElementBoundingRect
  interface BoundingRect {
    x: number
    y: number
    width: number
    height: number
  }

  // types of Playwright used in the JSDoc of the helper Playwright
  type PlaywrightConsoleMessage = import('playwright-core').ConsoleMessage
  type PlaywrightURLMatcher = Parameters<import('playwright-core').Page['waitForURL']>[0]
  type PlaywrightRequestMatcher = Parameters<import('playwright-core').Page['waitForRequest']>[0]
  type PlaywrightResponseMatcher = Parameters<import('playwright-core').Page['waitForResponse']>[0]
  type PlaywrightRouteURL = Parameters<import('playwright-core').BrowserContext['route']>[0]
  type PlaywrightRouteHandler = Parameters<import('playwright-core').BrowserContext['route']>[1]
  type PlaywrightRouteOptions = Parameters<import('playwright-core').BrowserContext['route']>[2]
  type PlaywrightClickOptions = Parameters<import('playwright-core').Locator['click']>[0]
  type PlaywrightFocusOptions = Parameters<import('playwright-core').Locator['focus']>[0]
  type PlaywrightBlurOptions = Parameters<import('playwright-core').Locator['blur']>[0]
  type PlaywrightDragAndDropOptions = Parameters<import('playwright-core').Page['dragAndDrop']>[2]
  type PlaywrightWaitForURLOptions = Parameters<import('playwright-core').Page['waitForURL']>[1]
  type PlaywrightWaitForNavigationOptions = Parameters<import('playwright-core').Page['waitForNavigation']>[0]
  type PlaywrightCookie = Awaited<ReturnType<import('playwright-core').BrowserContext['cookies']>>[number]
  type PlaywrightLocator = import('playwright-core').Locator
  type PlaywrightElementHandle = import('playwright-core').ElementHandle

  // properties of the helper Playwright, set when the browser starts
  interface Playwright {
    readonly browser: import('playwright-core').Browser
    readonly browserContext: import('playwright-core').BrowserContext
    readonly page: import('playwright-core').Page
  }

  interface PlaywrightTs {
    readonly browser: import('playwright-core').Browser
    readonly browserContext: import('playwright-core').BrowserContext
    readonly page: import('playwright-core').Page
  }

  /**
   * Features an acting helper supports. Plugins read them to decide what to capture.
   * `null` means the value is detected at runtime.
   */
  interface HelperCapabilities {
    screenshot: boolean | null
    video: boolean | null
    trace: boolean
    aria: boolean
    layout?: 'real' | 'none' | null
    xpath?: 'native' | 'polyfill' | null
    innerText?: 'native' | 'computed' | null
  }

  // Could get extended by user generated typings
  interface Methods extends ActorStatic {}
  interface I {}
  interface IHook {
    (callback: HookCallback): HookConfig
  }
  interface IHookSuite {
    (callback: HookSuiteCallback): HookConfig
  }
  interface IScenario {}
  interface IFeature {
    (title: string, opts?: { [key: string]: any }): FeatureConfig
  }
  interface CallbackOrder extends Array<any> {}
  interface SupportObject {
    I: CodeceptJS.I
  }
  namespace Translation {
    interface Actions {}
  }

  // Extending JSDoc generated typings

  // Types who are not be defined by JSDoc
  type actor = <T extends { [action: string]: (...args: any[]) => void }>(customSteps?: T & ThisType<WithTranslation<Methods & T>>) => WithTranslation<Methods & T>

  type ILocator =
    | { id: string }
    | { xpath: string }
    | { css: string }
    | { name: string }
    | { frame: string }
    | { android: string }
    | { ios: string }
    | { android: string; ios: string }
    | { react: string }
    | { shadow: string[] }
    | { custom: string }
    | { pw: string }
    | { role: string; name?: string; text?: string; exact?: boolean }
  interface CustomLocators {}
  interface OtherLocators {
    props?: object
  }
  type LocatorOrString = string | ILocator | Locator | OtherLocators | CustomLocators[keyof CustomLocators]

  type StringOrSecret = string | CodeceptJS.Secret

  interface StepPromise<T = any> extends Promise<T> {
    stepConfig(config: CodeceptJS.StepConfig): this
    timeout(seconds: number): this
    retry(retry: number | object): this
    customMessage(message: string): this
  }

  interface ElementStepPromise<T = any> extends StepPromise<T> {
    first(): this
    last(): this
    at(position: number): this
  }

  interface GherkinCallback {
    (test: Test): void | Promise<void>
  }
  interface GherkinEventEmitter {}
  interface GherkinHook {
    (callback: GherkinCallback): GherkinEventEmitter
  }
  interface HookCallback {
    // `suite` has type Mocha.Suite if hook (Background/Before/After) is called before `Feature()`
    // `suite` has type CodeceptJS.Suite if hook is called after `Feature()`
    (args: SupportObject & { suite: Mocha.Suite; test: Test }): void | Promise<void>
  }
  interface HookSuiteCallback {
    // `suite` has type Mocha.Suite if hook (BeforeSuite/AfterSuite) is called before `Feature()`
    // `suite` has type CodeceptJS.Suite if hook is called after `Feature()`
    (args: SupportObject & { suite: Mocha.Suite }): void | Promise<void>
  }
  interface Scenario extends IScenario {
    only: IScenario
    skip: IScenario
    todo: IScenario
  }
  interface Feature extends IFeature {
    only: IFeature
    skip: IFeature
  }
  interface IData {
    Scenario: IScenario
    only: { Scenario: IScenario }
  }

  interface IScenario {
    // Scenario.todo can be called only with a title.
    (title: string, callback?: HookCallback): ScenarioConfig
    (title: string, opts: { [key: string]: any }, callback: HookCallback): ScenarioConfig
  }

  interface Globals {
    codeceptjs: typeof codeceptjs
  }

  interface IParameterTypeDefinition<T> {
    name: string
    regexp: readonly RegExp[] | readonly string[] | RegExp | string
    transformer: (...match: string[]) => T
    useForSnippets?: boolean
    preferForRegexpMatch?: boolean
  }

  interface HookConfig {
    retry(retries?: number): HookConfig
  }

  function addStep(step: string | RegExp, fn: Function): Promise<void>

  interface PropertyHistory {
    steps: CodeceptJS.Step[]
    last(n?: number): CodeceptJS.Step[]
    find(fn: (step: CodeceptJS.Step) => boolean): CodeceptJS.Step | undefined
    filter(fn: (step: CodeceptJS.Step) => boolean): CodeceptJS.Step[]
  }

  interface PropertyWhenContext {
    I: CodeceptJS.I
    helper: any
    step: CodeceptJS.Step
    url: string | null
  }

  interface PropertyContext {
    when: any
    I: CodeceptJS.I
    helper: any
    step: CodeceptJS.Step
    before: any
    history: PropertyHistory
  }

  interface PropertyChain {
    when(fn: (context: PropertyWhenContext) => any): PropertyChain
    before(fn: (context: { I: CodeceptJS.I; helper: any; step: CodeceptJS.Step }) => any): PropertyChain
    timeout(ms: number): PropertyChain
    async(): PropertyChain
    retry(times: number): PropertyChain
    warning(): PropertyChain
    check(fn: (context: PropertyContext) => any): PropertyChain
  }

  interface PropertyFunction {
    (name: string): PropertyChain
    skip(name: string): PropertyChain
  }

  interface HealSuggestContext {
    step: CodeceptJS.Step
    error: Error
    test: any
    prevSteps: CodeceptJS.Step[]
    [key: string]: any
  }

  interface HealContext extends HealSuggestContext {
    I: CodeceptJS.I
    retryStep: (...args: any[]) => any
  }

  interface HealChain {
    steps(names: string | string[]): HealChain
    when(fn: (step: CodeceptJS.Step) => boolean): HealChain
    error(matcher: string | RegExp | ((error: Error) => boolean)): HealChain
    url(globs: string | string[]): HealChain
    grep(pattern: string | RegExp): HealChain
    priority(value: number): HealChain
    prepare(values: { [key: string]: (support: { I: CodeceptJS.I }) => any }): HealChain
    fix(fn: (context: HealContext) => any): HealChain
    suggest(fn: (context: HealSuggestContext) => any): HealChain
  }

  interface HealFunction {
    (name: string): HealChain
    skip(name: string): HealChain
  }

  interface PropertyRecord {
    property: string
    file: string | null
    severity: 'error' | 'warning'
    message: string
    test?: string
    step: { index: number; code: string; url: string | null }
    screenshot?: string
    count?: number
    tests?: string[]
  }

  interface PropertyCoverage {
    exercised: number
    passed: number
    violated: number
    errors: number
  }

  interface Properties {
    load(patterns: string | string[], dir?: string): Promise<any[]>
    onViolation(fn: (record: PropertyRecord) => void): void
    results(): { violations: PropertyRecord[]; errors: PropertyRecord[]; coverage: { [property: string]: PropertyCoverage } }
    reset(): void
    noErrors(): void
  }
}

// Globals
declare const codecept_dir: string
declare const output_dir: string

declare const pause: typeof CodeceptJS.pause
declare const Property: CodeceptJS.PropertyFunction
declare const codeceptjs: typeof CodeceptJS
declare function inject(): CodeceptJS.SupportObject
declare function inject<T extends keyof CodeceptJS.SupportObject>(name: T): CodeceptJS.SupportObject[T]

// BDD
declare const Given: typeof CodeceptJS.addStep
declare const When: typeof CodeceptJS.addStep
declare const Then: typeof CodeceptJS.addStep

declare const Feature: CodeceptJS.Feature
declare const Scenario: CodeceptJS.Scenario
declare const xScenario: CodeceptJS.IScenario
declare const xFeature: CodeceptJS.IFeature
declare function Data(data: any): CodeceptJS.IData
declare function xData(data: any): CodeceptJS.IData
declare function DefineParameterType(options: CodeceptJS.IParameterTypeDefinition<any>): void

// Hooks
declare const BeforeSuite: CodeceptJS.IHookSuite
declare const AfterSuite: CodeceptJS.IHookSuite
declare const Background: CodeceptJS.IHook
declare const Before: CodeceptJS.IHook
declare const After: CodeceptJS.IHook
declare const GherkinBefore: CodeceptJS.GherkinHook
declare const GherkinAfter: CodeceptJS.GherkinHook

// Plugins
declare const __: any

interface Window {
  resq: any
}

declare namespace NodeJS {
  interface Process {
    profile: string
  }

  interface Global extends CodeceptJS.Globals {
    codecept_dir: typeof codecept_dir
    output_dir: typeof output_dir

    pause: typeof pause
    Property: typeof Property
    inject: typeof inject

    // BDD
    Given: typeof Given
    When: typeof When
    Then: typeof Then
    DefineParameterType: typeof DefineParameterType
  }
}

declare namespace Mocha {
  interface MochaGlobals {
    Feature: typeof Feature
    Scenario: typeof Scenario
    xFeature: typeof xFeature
    xScenario: typeof xScenario
    Data: typeof Data
    xData: typeof xData
    BeforeSuite: typeof BeforeSuite
    AfterSuite: typeof AfterSuite
    Background: typeof Background
    Before: typeof Before
    After: typeof After
  }

  interface Suite extends SuiteRunnable {
    tags: any[]
    comment: string
    feature: any
  }

  interface Test extends Runnable {
    example?: { index: number; name: string }
    artifacts: []
    tags: any[]
  }
}

// Internal API types
declare module 'codeceptjs' {
  export default codeceptjs

  /**
   * Dependency Injection Container
   * Provides access to helpers, support objects, plugins, and translation
   */
  export const container: typeof CodeceptJS.Container

  /**
   * Test runner class
   */
  export const codecept: typeof CodeceptJS.Codecept

  /**
   * Output module for printing messages
   */
  export const output: typeof CodeceptJS.output

  /**
   * Event dispatcher for listening to CodeceptJS events
   */
  export const event: typeof CodeceptJS.event

  /**
   * Global promise chain recorder
   */
  export const recorder: CodeceptJS.recorder

  /**
   * Configuration module
   */
  export const config: typeof CodeceptJS.Config

  /**
   * Actor (I) constructor
   */
  export const actor: CodeceptJS.actor

  /**
   * Base Helper class
   */
  export const helper: typeof CodeceptJS.Helper

  /**
   * Pause execution until user input
   */
  export const pause: typeof CodeceptJS.pause

  /**
   * Execute steps within specific context
   */
  export const within: typeof CodeceptJS.within

  /**
   * Create data tables for data-driven tests
   */
  export const dataTable: typeof CodeceptJS.DataTable

  /**
   * Create data table arguments
   */
  export const dataTableArgument: typeof CodeceptJS.DataTableArgument

  /**
   * Shared store for test data
   */
  export const store: typeof CodeceptJS.store

  /**
   * Locator builder
   */
  export const locator: typeof CodeceptJS.Locator

  /**
   * Auto-healing module
   */
  export const heal: any

  /**
   * Declares a heal recipe
   */
  export const Heal: CodeceptJS.HealFunction

  /**
   * AI assistant module
   */
  export const ai: any

  /**
   * Workers for parallel execution
   */
  export const Workers: any

  /**
   * Secret value type for sensitive data
   */
  export const Secret: typeof CodeceptJS.Secret

  /**
   * Create a secret value
   */
  export const secret: typeof CodeceptJS.Secret.secret

  export const session: typeof CodeceptJS.session

  export const inject: typeof globalThis.inject

  export const locate: typeof CodeceptJS.Locator.build

  /**
   * Declares a property checked by the properties plugin
   */
  export const Property: CodeceptJS.PropertyFunction

  /**
   * Loaded properties and their results
   */
  export const properties: CodeceptJS.Properties
}

declare module '@codeceptjs/helper' {
  export default CodeceptJS.Helper
}
