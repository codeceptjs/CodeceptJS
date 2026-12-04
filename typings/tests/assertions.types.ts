import { expectAssignable, expectError, expectType } from 'tsd'
import assertions, { Assertion, empty, equals, fileEquals, fileIncludes, hopeThat, includes, truth, urlEquals } from 'codeceptjs/assertions'

expectType<void>(equals('cart total').assert('$42.00', '$42.00'))
expectType<void>(equals('session id').negate('abc', 'def', 'the session must change'))
expectType<void>(urlEquals('http://localhost').assert('/home', 'http://localhost/home'))
expectType<void>(fileEquals('output.txt').assert('content', 'content'))
expectType<void>(includes('page title').assert('Welcome', 'Welcome home'))
expectType<void>(includes('search results').negate('miles', ['first', 'second']))
expectType<void>(fileIncludes('output.txt').assert('line', 'first line'))
expectType<void>(empty('form errors').assert([]))
expectType<void>(truth('session cookie', 'to be set').assert({ name: 'session' }))
expectType<Promise<boolean>>(hopeThat(() => {}))
expectType<void>(assertions.equals('total').assert(1, 1))

const assertion = new Assertion((a: number, b: number) => a > b, { subject: 'count' })
expectType<void>(assertion.assert(2, 1))
expectAssignable<Error>(assertion.getException())

expectError(includes('page title').assert(1, 'Welcome'))
expectError(truth(42))
