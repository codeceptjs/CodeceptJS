export { hopeThat } from './effects.js'

/** Error of a failed assertion, its message is built from the template and the parameters */
export interface AssertionFailedError extends Error {
  params: Record<string, any>
  template: string
  showDiff: boolean
  actual: any
  expected: any
  inspect(): string
  cliMessage(): string
}

/** Base class of the assertions: `assert()` fails if the comparator returns false, `negate()` if it returns true */
export declare class Assertion {
  constructor(comparator: (...args: any[]) => boolean, params?: Record<string, any>)
  comparator: (...args: any[]) => boolean
  params: Record<string, any>
  assert(...args: any[]): void
  negate(...args: any[]): void
  addAssertParams(...args: any[]): void
  getException(): AssertionFailedError
  getFailedAssertion(): AssertionFailedError
  getFailedNegation(): AssertionFailedError
}

export interface EqualityAssertion extends Assertion {
  assert(expected: any, actual: any, customMessage?: string): void
  negate(expected: any, actual: any, customMessage?: string): void
}

export interface InclusionAssertion extends Assertion {
  assert(needle: string, haystack: string | string[], customMessage?: string): void
  negate(needle: string, haystack: string | string[], customMessage?: string): void
}

export interface ValueAssertion extends Assertion {
  assert(value: any, customMessage?: string): void
  negate(value: any, customMessage?: string): void
}

export declare function equals(subject: string): EqualityAssertion
export declare function urlEquals(baseUrl: string): EqualityAssertion
export declare function fileEquals(file: string): EqualityAssertion
export declare function includes(subject?: string): InclusionAssertion
export declare function fileIncludes(file: string): InclusionAssertion
export declare function empty(subject: string): ValueAssertion
export declare function truth(subject: string, type?: string): ValueAssertion

declare const assertions: {
  Assertion: typeof Assertion
  equals: typeof equals
  urlEquals: typeof urlEquals
  fileEquals: typeof fileEquals
  includes: typeof includes
  fileIncludes: typeof fileIncludes
  empty: typeof empty
  truth: typeof truth
  hopeThat: typeof import('./effects.js').hopeThat
}
export default assertions
