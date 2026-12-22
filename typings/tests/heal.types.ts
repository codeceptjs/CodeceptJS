import { expectType } from 'tsd'
import { Heal } from 'codeceptjs'

expectType<CodeceptJS.HealChain>(
  Heal('dismiss overlay')
    .steps(['click', 'doubleClick'])
    .error(/intercepts pointer events/)
    .url('/app/**')
    .grep('@flaky')
    .priority(1)
    .fix(({ I, retryStep }) => {
      expectType<CodeceptJS.I>(I)
      retryStep({ role: 'button', name: 'Close' })
    }),
)

expectType<CodeceptJS.HealChain>(
  Heal('ai')
    .when(step => step.name === 'click')
    .prepare({ html: ({ I }) => I })
    .suggest(({ step, error, html }) => {
      expectType<string>(step.name)
      expectType<Error>(error)
      return html
    }),
)

expectType<CodeceptJS.HealChain>(Heal.skip('skipped').fix(() => {}))
