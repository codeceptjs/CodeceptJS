import { expectError, expectType } from 'tsd'
import { actor } from 'codeceptjs'
import type { Translate } from '../utils.js'

// steps as `codeceptjs def` adds them to `I` with `WithTranslation<Methods>`
interface Steps {
  login(name: string): void
  grabName(): Promise<string>
}

declare const I: CodeceptJS.WithTranslation<Steps>
expectType<void>(I.login('user'))
expectType<Promise<string>>(I.grabName())
expectError(I.login())
expectError(I.unknownStep())

// actor() returns the custom steps with `WithTranslation`
const custom = actor({
  logout() {},
})
expectType<void>(custom.logout())
expectError(custom.logout('user'))
expectError(custom.unknownStep())

// the actions of a translation, as `codeceptjs def` declares them in an interface
interface Actions {
  login: 'anmelden'
}

declare const translated: Translate<Steps, Actions>
expectType<void>(translated.anmelden('user'))
expectType<Promise<string>>(translated.grabName())
