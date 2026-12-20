import { expectType } from 'tsd'
import { Property as ImportedProperty, properties } from 'codeceptjs'

expectType<CodeceptJS.PropertyChain>(
  Property('Escape closes an open dialog')
    .when(step => step.name === 'pressKey')
    .url('/projects/*')
    .before(({ I, step }) => {
      expectType<CodeceptJS.I>(I)
      return { element: step.element }
    })
    .timeout(2000)
    .retry(1)
    .warning()
    .check(({ I, before }) => {
      expectType<CodeceptJS.I>(I)
      return before
    }),
)

expectType<CodeceptJS.PropertyChain>(
  ImportedProperty('Save succeeds')
    .async()
    .check(async ({ step, history }) => {
      const response = await step.waitForResponse({ method: ['POST', 'PUT'] })
      expectType<number>(response.status)
      expectType<CodeceptJS.PropertyStepRecord[]>(history.last(2))
    }),
)

expectType<CodeceptJS.PropertyChain>(Property.skip('skipped').check(() => {}))
expectType<void>(properties.noErrors())
expectType<CodeceptJS.PropertyCoverage>(properties.results().coverage['Save succeeds'])
