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
    .before(({ helper }) => ({ response: helper.page.waitForResponse(() => true) }))
    .check(async ({ step, before, history }) => {
      expectType<string>(step.name)
      expectType<string>(step.toCode())
      await before.response
      expectType<CodeceptJS.Step[]>(history.last(2))
    }),
)

expectType<CodeceptJS.PropertyChain>(Property.skip('skipped').check(() => {}))
expectType<void>(properties.noErrors())
expectType<CodeceptJS.PropertyCoverage>(properties.results().coverage['Save succeeds'])
