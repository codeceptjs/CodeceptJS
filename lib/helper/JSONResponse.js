import Helper from '@codeceptjs/helper'
import assert from 'assert'
import { z } from 'zod'

/**
 * This helper allows performing assertions on JSON responses paired with following helpers:
 *
 * * REST
 * * GraphQL
 * * Playwright
 *
 * It can check status codes, response data, response structure.
 *
 *
 * ## Configuration
 *
 * * `requestHelper` - a helper which will perform requests. `REST` by default, also `Playwright` or `GraphQL` can be used. Custom helpers must have `onResponse` hook in their config, which will be executed when request is performed.
 *
 * ### Examples
 *
 * Zero-configuration when paired with REST:
 *
 * ```js
 * // inside codecept.conf.js
 *{
 *   helpers: {
 *     REST: {
 *       endpoint: 'http://site.com/api',
 *     },
 *     JSONResponse: {}
 *   }
 *}
 * ```
 * Explicitly setting request helper if you use `makeApiRequest` of Playwright to perform requests and not paired REST:
 *
 * ```js
 * // inside codecept.conf.js
 * // ...
 *   helpers: {
 *     Playwright: {
 *       url: 'https://localhost',
 *       browser: 'chromium',
 *     },
 *     JSONResponse: {
 *       requestHelper: 'Playwright',
 *     }
 *   }
 * ```
 * ## Access From Helpers
 *
 * If you plan to add custom assertions it is recommended to create a helper that will retrieve response object from JSONResponse:
 *
 *
 * ```js
 * // inside custom helper
 * const response = this.helpers.JSONResponse.response;
 * ```
 *
 * ## Methods
 */
class JSONResponse extends Helper {
  constructor(config = {}) {
    super(config)
    this.options = {
      requestHelper: 'REST',
    }
    this.options = { ...this.options, ...config }
  }

  _beforeSuite() {
    this.response = null
    if (!this.helpers[this.options.requestHelper]) {
      throw new Error(`Error setting JSONResponse, helper ${this.options.requestHelper} is not enabled in config, helpers: ${Object.keys(this.helpers)}`)
    }
    const origOnResponse = this.helpers[this.options.requestHelper].options.onResponse
    this.helpers[this.options.requestHelper].options.onResponse = response => {
      this.response = response
      if (typeof origOnResponse === 'function') origOnResponse(response)
    }
  }

  _before() {
    this.response = null
  }

  /**
   * Checks that response code is equal to the provided one
   *
   * ```js
   * I.seeResponseCodeIs(200);
   * ```
   *
   * @param {number} code
   */
  seeResponseCodeIs(code) {
    this._checkResponseReady()
    assert.strictEqual(this.response.status, code, 'Response code is not the same as expected')
  }

  /**
   * Checks that response code is not equal to the provided one
   *
   * ```js
   * I.dontSeeResponseCodeIs(500);
   * ```
   *
   * @param {number} code
   */
  dontSeeResponseCodeIs(code) {
    this._checkResponseReady()
    assert.notStrictEqual(this.response.status, code)
  }

  /**
   * Checks that the response code is 4xx
   */
  seeResponseCodeIsClientError() {
    this._checkResponseReady()
    this._checkResponseCode(400, 499)
  }

  /**
   * Checks that the response code is 3xx
   */
  seeResponseCodeIsRedirection() {
    this._checkResponseReady()
    this._checkResponseCode(300, 399)
  }

  /**
   * Checks that the response code is 5xx
   */
  seeResponseCodeIsServerError() {
    this._checkResponseReady()
    this._checkResponseCode(500, 599)
  }

  /**
   * Checks that the response code is 2xx
   * Use it instead of seeResponseCodeIs(200) if server can return 204 instead.
   *
   * ```js
   * I.seeResponseCodeIsSuccessful();
   * ```
   */
  seeResponseCodeIsSuccessful() {
    this._checkResponseReady()
    this._checkResponseCode(200, 299)
  }

  /**
   * Checks for deep inclusion of a provided json in a response data.
   *
   * ```js
   * // response.data == { user: { name: 'jon', email: 'jon@doe.com' } }
   *
   * I.seeResponseContainsJson({ user: { email: 'jon@doe.com' } });
   * ```
   * If an array is received, checks that at least one element contains JSON
   * ```js
   * // response.data == [{ user: { name: 'jon', email: 'jon@doe.com' } }]
   *
   * I.seeResponseContainsJson({ user: { email: 'jon@doe.com' } });
   * ```
   *
   * @param {object} json
   */
  seeResponseContainsJson(json = {}) {
    this._checkResponseReady()
    if (Array.isArray(this.response.data)) {
      let found = false
      for (const el of this.response.data) {
        try {
          this._assertContains(el, json)
          found = true
          break
        } catch (err) {
          continue
        }
      }
      assert(found, `No elements in array matched ${JSON.stringify(json)}`)
    } else {
      this._assertContains(this.response.data, json)
    }
  }

  /**
   * Checks for deep inclusion of a provided json in a response data.
   *
   * ```js
   * // response.data == { data: { user: 1 } }
   *
   * I.dontSeeResponseContainsJson({ user: 2 });
   * ```
   * If an array is received, checks that no element of array contains json:
   * ```js
   * // response.data == [{ user: 1 }, { user: 3 }]
   *
   * I.dontSeeResponseContainsJson({ user: 2 });
   * ```
   *
   * @param {object} json
   */
  dontSeeResponseContainsJson(json = {}) {
    this._checkResponseReady()
    if (Array.isArray(this.response.data)) {
      for (const data of this.response.data) {
        if (this._contains(data, json)) {
          assert.fail(`Found matching element: ${JSON.stringify(data)}`)
        }
      }
    } else if (this._contains(this.response.data, json)) {
      assert.fail('Response contains the JSON')
    }
  }

  /**
   * Checks for deep inclusion of a provided json in a response data.
   *
   * ```js
   * // response.data == { user: { name: 'jon', email: 'jon@doe.com' } }
   *
   * I.seeResponseContainsKeys(['user']);
   * ```
   *
   * If an array is received, check is performed for each element of array:
   *
   * ```js
   * // response.data == [{ user: 'jon' }, { user: 'matt'}]
   *
   * I.seeResponseContainsKeys(['user']);
   * ```
   *
   * @param {array} keys
   */
  seeResponseContainsKeys(keys = []) {
    this._checkResponseReady()
    if (Array.isArray(this.response.data)) {
      for (const data of this.response.data) {
        for (const key of keys) {
          assert(hasKey(data, key), `Key "${key}" is not found in ${JSON.stringify(data)}`)
        }
      }
    } else {
      for (const key of keys) {
        assert(hasKey(this.response.data, key), `Key "${key}" is not found in ${JSON.stringify(this.response.data)}`)
      }
    }
  }

  /**
   * Executes a callback function passing in `response` object and assert
   * Use it to perform custom checks of response data
   *
   * ```js
   * I.seeResponseValidByCallback(({ data, status }) => {
   *   assert.strictEqual(status, 200);
   *   assert('user' in data);
   *   assert('company' in data);
   * });
   * ```
   *
   * @param {function} fn
   */
  seeResponseValidByCallback(fn) {
    this._checkResponseReady()
    fn({ ...this.response, assert })
    printFirstLine(fn)
  }

  /**
   * Checks that response data equals to expected:
   *
   * ```js
   * // response.data is { error: 'Not allowed' }
   *
   * I.seeResponseEquals({ error: 'Not allowed' })
   * ```
   * @param {object} resp
   */
  seeResponseEquals(resp) {
    this._checkResponseReady()
    assert.deepStrictEqual(this.response.data, resp)
  }

  /**
   * Validates JSON structure of response using [Zod library](https://zod.dev).
   * See [Zod API](https://zod.dev/) for complete reference on usage.
   *
   * Use pre-initialized Zod instance by passing function callback:
   *
   * ```js
   * // response.data is { name: 'jon', id: 1 }
   *
   * I.seeResponseMatchesJsonSchema(z => {
   *   return z.object({
   *     name: z.string(),
   *     id: z.number()
   *   })
   * });
   *
   * // or pass a valid schema
   * import { z } from 'zod';
   *
   * I.seeResponseMatchesJsonSchema(z.object({
   *   name: z.string(),
   *   id: z.number()
   * }));
   * ```
   *
   * @param {any} fnOrSchema
   */
  seeResponseMatchesJsonSchema(fnOrSchema) {
    this._checkResponseReady()
    let schema = fnOrSchema
    if (typeof fnOrSchema === 'function') {
      schema = fnOrSchema(z)
      printFirstLine(fnOrSchema)
    }
    if (!schema) throw new Error('Empty Zod schema provided, see https://zod.dev/ for details')
    if (!(schema instanceof z.ZodType)) throw new Error('Invalid Zod schema provided, see https://zod.dev/ for details')
    schema.toString = () => schema._def.description || JSON.stringify(schema._def)
    const result = schema.parse(this.response.data)
    if (!result) {
      throw new Error('Schema validation failed')
    }
  }

  _checkResponseReady() {
    if (!this.response) throw new Error('Response is not available')
  }

  _checkResponseCode(from, to) {
    const { status } = this.response
    assert(status >= from && status <= to, `Response code is ${status}, expected a code from ${from} to ${to}`)
  }

  _contains(actual, expected) {
    try {
      this._assertContains(actual, expected)
      return true
    } catch (err) {
      return false
    }
  }

  _assertContains(actual, expected) {
    for (const key in expected) {
      assert(hasKey(actual, key), `Key "${key}" not found in ${JSON.stringify(actual)}`)
      if (typeof expected[key] === 'object' && expected[key] !== null) {
        if (Array.isArray(expected[key])) {
          // Handle array comparison: each expected element should have a match in actual array
          assert(Array.isArray(actual[key]), `Expected array for key "${key}", but got ${typeof actual[key]}`)
          for (const expectedItem of expected[key]) {
            let found = false
            for (const actualItem of actual[key]) {
              try {
                if (expectedItem && typeof expectedItem === 'object') {
                  this._assertContains(actualItem, expectedItem)
                } else {
                  assert.deepStrictEqual(actualItem, expectedItem)
                }
                found = true
                break
              } catch (err) {
                continue
              }
            }
            assert(found, `No matching element found in array for ${JSON.stringify(expectedItem)}`)
          }
        } else {
          this._assertContains(actual[key], expected[key])
        }
      } else {
        assert.deepStrictEqual(actual[key], expected[key], `Values for key "${key}" don't match`)
      }
    }
  }
}

export { JSONResponse, JSONResponse as default }

function hasKey(data, key) {
  return data !== null && typeof data === 'object' && key in data
}

// Steps print a function of several lines as the first line of its body
function printFirstLine(fn) {
  const lines = fn.toString().split('\n')
  if (lines.length > 1) fn.toString = () => `${lines[1]}...`
}
