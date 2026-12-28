import * as chai from 'chai'
import { z } from 'zod'
import { JSONResponse } from '../../lib/helper/JSONResponse.js'
import Container from '../../lib/container.js'
import * as codeceptjs from '../../lib/index.js'

const expect = chai.expect
global.codeceptjs = codeceptjs.default || codeceptjs

const data = {
  posts: [
    {
      id: 1,
      title: 'json-server',
      author: 'davert',
    },
    {
      id: 2,
    },
  ],
  user: {
    name: 'davert',
  },
}

let restHelper
let I

describe('JSONResponse', () => {
  beforeEach(async () => {
    await Container.create({
      helpers: {
        REST: {},
      },
    })

    I = new JSONResponse()
    I._beforeSuite()
    restHelper = Container.helpers('REST')
  })

  describe('response codes', () => {
    it('should check 200x codes', async () => {
      restHelper.options.onResponse({ status: 204 })
      I.seeResponseCodeIs(204)
      I.dontSeeResponseCodeIs(200)
      I.seeResponseCodeIsSuccessful()
    })

    it('should check 300x codes', async () => {
      restHelper.options.onResponse({ status: 304 })
      I.seeResponseCodeIs(304)
      I.dontSeeResponseCodeIs(200)
      I.seeResponseCodeIsRedirection()
    })

    it('should check 400x codes', async () => {
      restHelper.options.onResponse({ status: 404 })
      I.seeResponseCodeIs(404)
      I.dontSeeResponseCodeIs(200)
      I.seeResponseCodeIsClientError()
    })

    it('should check 500x codes', async () => {
      restHelper.options.onResponse({ status: 504 })
      I.seeResponseCodeIs(504)
      I.dontSeeResponseCodeIs(200)
      I.seeResponseCodeIsServerError()
    })

    it('should throw error on invalid code', () => {
      restHelper.options.onResponse({ status: 504 })
      expect(() => I.seeResponseCodeIs(200)).to.throw('Response code')
    })

    it('should tell the response code when it is out of range', () => {
      restHelper.options.onResponse({ status: 404 })
      expect(() => I.seeResponseCodeIsSuccessful()).to.throw('Response code is 404, expected a code from 200 to 299')
      expect(() => I.seeResponseCodeIsRedirection()).to.throw('Response code is 404, expected a code from 300 to 399')
      expect(() => I.seeResponseCodeIsServerError()).to.throw('Response code is 404, expected a code from 500 to 599')
      restHelper.options.onResponse({ status: 200 })
      expect(() => I.seeResponseCodeIsClientError()).to.throw('Response code is 200, expected a code from 400 to 499')
    })
  })

  describe('response data', () => {
    it('should check for json inclusion', () => {
      restHelper.options.onResponse({ data })
      I.seeResponseContainsJson({
        posts: [{ id: 2 }],
      })
      I.seeResponseContainsJson({
        posts: [{ id: 1, author: 'davert' }],
      })
      expect(() => I.seeResponseContainsJson({ posts: [{ id: 2, author: 'boss' }] })).to.throw('No matching element found in array for {"id":2,"author":"boss"}')
    })

    it('should check for json inclusion - returned Array', () => {
      const arrayData = [{ ...data }]
      restHelper.options.onResponse({ data: arrayData })
      I.seeResponseContainsJson({
        posts: [{ id: 2 }],
      })
      I.seeResponseContainsJson({
        posts: [{ id: 1, author: 'davert' }],
      })
      expect(() => I.seeResponseContainsJson({ posts: [{ id: 2, author: 'boss' }] })).to.throw('No elements in array matched {"posts":[{"id":2,"author":"boss"}]}')
    })

    it('should check for json inclusion - returned Array of 2 items', () => {
      const arrayData = [{ ...data }, { posts: { id: 3 } }]
      restHelper.options.onResponse({ data: arrayData })
      I.seeResponseContainsJson({
        posts: { id: 3 },
      })
    })

    it('should check for json inclusion - arrays of plain values', () => {
      restHelper.options.onResponse({ data: { tags: ['a', 'b'], ids: [1, 2], flags: [true] } })
      I.seeResponseContainsJson({ tags: ['b'], ids: [2], flags: [true] })
      expect(() => I.seeResponseContainsJson({ tags: ['z'] })).to.throw('No matching element found in array for "z"')
      expect(() => I.seeResponseContainsJson({ ids: [99] })).to.throw('No matching element found in array for 99')
      expect(() => I.seeResponseContainsJson({ flags: [false] })).to.throw('No matching element found in array for false')
    })

    it('should simply check for json inclusion', () => {
      restHelper.options.onResponse({ data: { user: { name: 'jon', email: 'jon@doe.com' } } })
      I.seeResponseContainsJson({ user: { name: 'jon' } })
      I.dontSeeResponseContainsJson({ user: { name: 'jo' } })
      I.dontSeeResponseContainsJson({ name: 'joe' })
    })

    it('should simply check for json inclusion - returned Array', () => {
      restHelper.options.onResponse({ data: [{ user: { name: 'jon', email: 'jon@doe.com' } }] })
      I.seeResponseContainsJson({ user: { name: 'jon' } })
      I.dontSeeResponseContainsJson({ user: { name: 'jo' } })
      I.dontSeeResponseContainsJson({ name: 'joe' })
    })

    it('should fail dontSeeResponseContainsJson when the response contains the json', () => {
      restHelper.options.onResponse({ data: { user: { name: 'jon', email: 'jon@doe.com' } } })
      expect(() => I.dontSeeResponseContainsJson({ user: { name: 'jon' } })).to.throw('Response contains the JSON')
    })

    it('should fail dontSeeResponseContainsJson when an element of the returned Array contains the json', () => {
      restHelper.options.onResponse({ data: [{ user: { name: 'joe' } }, { user: { name: 'jon', email: 'jon@doe.com' } }] })
      expect(() => I.dontSeeResponseContainsJson({ user: { name: 'jon' } })).to.throw('Found matching element')
    })

    it('should simply check for json equality', () => {
      restHelper.options.onResponse({ data: { user: 1 } })
      I.seeResponseEquals({ user: 1 })
    })

    it('should simply check for json equality - returned Array', () => {
      restHelper.options.onResponse({ data: [{ user: 1 }] })
      I.seeResponseEquals([{ user: 1 }])
    })

    it('should check json contains keys', () => {
      restHelper.options.onResponse({ data: { user: 1, post: 2 } })
      I.seeResponseContainsKeys(['user', 'post'])
    })

    it('should tell the missing key when the response has a value of another type', () => {
      restHelper.options.onResponse({ data: { user: null, post: 'hello' } })
      expect(() => I.seeResponseContainsJson({ user: { name: 'jon' } })).to.throw('Key "name" not found in null')
      expect(() => I.seeResponseContainsJson({ post: { title: 'hello' } })).to.throw('Key "title" not found in "hello"')
      restHelper.options.onResponse({ data: '' })
      expect(() => I.seeResponseContainsJson({ user: 1 })).to.throw('Key "user" not found in ""')
      expect(() => I.seeResponseContainsKeys(['user'])).to.throw('Key "user" is not found in ""')
      restHelper.options.onResponse({ data: [null] })
      expect(() => I.seeResponseContainsKeys(['user'])).to.throw('Key "user" is not found in null')
    })

    it('should check json contains keys - returned Array', () => {
      restHelper.options.onResponse({ data: [{ user: 1, post: 2 }] })
      I.seeResponseContainsKeys(['user', 'post'])
    })

    it('should check for json by callback', () => {
      restHelper.options.onResponse({ data })
      const fn = ({ assert, data }) => {
        assert('posts' in data)
        assert('user' in data)
      }
      I.seeResponseValidByCallback(fn)
      expect(fn.toString()).to.include("assert('posts' in data)")
    })

    it('should print a callback of one line and a callback used again', () => {
      restHelper.options.onResponse({ data })
      const oneLine = ({ assert, data }) => assert('posts' in data)
      I.seeResponseValidByCallback(oneLine)
      expect(oneLine.toString()).to.equal("({ assert, data }) => assert('posts' in data)")

      const usedAgain = ({ assert, data }) => {
        assert('posts' in data)
      }
      I.seeResponseValidByCallback(usedAgain)
      I.seeResponseValidByCallback(usedAgain)
      expect(usedAgain.toString()).to.include("assert('posts' in data)")

      const schema = z => z.object({ user: z.object({ name: z.string() }) })
      I.seeResponseMatchesJsonSchema(schema)
      expect(schema.toString()).to.include('z.object')
    })

    it('should check for json by zod schema', () => {
      restHelper.options.onResponse({ data })
      const schema = z.object({
        posts: z.array(
          z.object({
            id: z.number(),
            author: z.string().optional(),
            title: z.string().optional(),
          }),
        ),
        user: z.object({
          name: z.string(),
        }),
      })
      const fn = () => {
        return schema
      }
      I.seeResponseMatchesJsonSchema(fn)
      I.seeResponseMatchesJsonSchema(schema)
    })

    it('should throw error when zod validation fails', () => {
      restHelper.options.onResponse({ data: { name: 'invalid', age: 'not_a_number' } })
      const schema = z.object({
        name: z.string(),
        age: z.number(),
      })
      expect(() => I.seeResponseMatchesJsonSchema(schema)).to.throw(z.ZodError, 'age')
    })
  })
})
