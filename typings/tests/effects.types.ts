import { expectType } from 'tsd'
import effects, { hopeThat, isEffectActive, retryTo, tryTo, within } from 'codeceptjs/effects'

expectType<Promise<boolean>>(tryTo(() => {}))
expectType<Promise<boolean>>(retryTo(() => {}, 3))
expectType<Promise<boolean>>(hopeThat(() => {}))
expectType<Promise<any> | undefined>(within('#section', () => {}))
expectType<boolean>(isEffectActive())

expectType<Promise<boolean>>(effects.tryTo(() => {}))
expectType<Promise<any> | undefined>(effects.within('#section', () => {}))
expectType<boolean>(effects.isEffectActive())

expectType<void>(hopeThat.noErrors())
expectType<void>(effects.hopeThat.noErrors())
