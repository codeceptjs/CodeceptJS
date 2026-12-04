import type { Locator } from './shared.js'

export interface HopeThat {
  /** Runs the steps of the callback as a soft assertion: a failure is recorded, and the test goes on */
  (fn: () => void): Promise<boolean>
  /** Fails the test if a soft assertion of `hopeThat` failed in it */
  noErrors(): void
}

/** Runs the steps of the callback, a failure returns false instead of failing the test */
export declare function tryTo(fn: () => void): Promise<boolean>
/** Runs the steps of the callback again until they pass or `maxTries` is reached */
export declare function retryTo(fn: (tries: number) => Promise<void> | void, maxTries: number, pollInterval?: number): Promise<boolean>
export declare const hopeThat: HopeThat
/** Runs the steps of the callback inside the element or frame of the locator */
export declare function within(context: Locator, fn: (...params: any[]) => any): Promise<any> | undefined
/** True while steps run inside `tryTo` or a `retryTo` attempt that will be retried */
export declare function isEffectActive(): boolean

declare const effects: {
  tryTo: typeof tryTo
  retryTo: typeof retryTo
  hopeThat: HopeThat
  within: typeof within
  isEffectActive: typeof isEffectActive
}
export default effects
