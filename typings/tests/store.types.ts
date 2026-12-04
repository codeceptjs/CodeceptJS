import { expectError, expectType } from 'tsd'
import store from 'codeceptjs/store'

expectType<boolean>(store.debugMode)
expectType<boolean>(store.dryRun)
expectType<string | null>(store.outputDir)
expectType<void>(store.initialize({ codeceptDir: '/tests', outputDir: '/tests/output' }))

expectError(store.initialize({ codeceptDir: '/tests' }))
