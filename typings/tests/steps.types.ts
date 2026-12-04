import { expectAssignable, expectType } from 'tsd'
import step, { EndSection, Section, type StepConfig } from 'codeceptjs/steps'

expectType<StepConfig>(step.timeout(5))
expectType<StepConfig>(step.retry(3).timeout(5))
expectType<StepConfig>(step.opts({ elementIndex: 'last', exact: true }))
expectType<StepConfig>(step.customMessage('the button must be visible'))
expectType<any>(Section('Login'))
expectType<any>(EndSection())

// the step configuration fits the steps of the helpers
expectAssignable<CodeceptJS.StepConfig>(step.timeout(5))
