import path from 'path'
import Helper from '@codeceptjs/helper'
import REST from './REST.js'
import store from '../store.js'
import { resolveImportModulePath } from '../utils.js'

/**
 * Helper for managing remote data using REST API.
 * Uses data generators like [rosie](https://github.com/rosiejs/rosie) or factory girl to create new record.
 *
 * By defining a factory you set the rules of how data is generated.
 * This data will be saved on server via REST API and deleted in the end of a test.
 *
 * ## Use Case
 *
 * Acceptance tests interact with a websites using UI and real browser.
 * There is no way to create data for a specific test other than from user interface.
 * That makes tests slow and fragile. Instead of testing a single feature you need to follow all creation/removal process.
 *
 * This helper solves this problem.
 * Most of web application have API, and it can be used to create and delete test records.
 * By combining REST API with Factories you can easily create records for tests:
 *
 * ```js
 * I.have('user', { login: 'davert', email: 'davert@mail.com' });
 * let id = await I.have('post', { title: 'My first post'});
 * I.haveMultiple('comment', 3, {post_id: id});
 * ```
 *
 * To make this work you need
 *
 * 1. REST API endpoint which allows to perform create / delete requests and
 * 2. define data generation rules
 *
 * ### Setup
 *
 * Install [Rosie](https://github.com/rosiejs/rosie) and [Faker](https://www.npmjs.com/package/faker) libraries.
 *
 * ```sh
 * npm i rosie @faker-js/faker --save-dev
 * ```
 *
 * Create a factory file for a resource.
 *
 * See the example for Posts factories:
 *
 * ```js
 * // tests/factories/posts.js
 *
 * const { Factory } = require('rosie');
 * const { faker } = require('@faker-js/faker');
 *
 * module.exports = new Factory()
 *    // no need to set id, it will be set by REST API
 *    .attr('author', () => faker.person.findName())
 *    .attr('title', () => faker.lorem.sentence())
 *    .attr('body', () => faker.lorem.paragraph());
 * ```
 * For more options see [rosie documentation](https://github.com/rosiejs/rosie).
 *
 * Then configure ApiDataHelper to match factories and REST API:

 * ### Configuration
 *
 * ApiDataFactory has following config options:
 *
 * * `endpoint`: base URL for the API to send requests to.
 * * `cleanup` (default: true): should inserted records be deleted up after tests
 * * `factories`: list of defined factories
 * * `returnId` (default: false): return id instead of a complete response when creating items.
 * * `headers`: list of headers
 * * `REST`: configuration for REST requests
 *
 * See the example:
 *
 * ```js
 *  ApiDataFactory: {
 *    endpoint: "http://user.com/api",
 *    cleanup: true,
 *    headers: {
 *      'Content-Type': 'application/json',
 *      'Accept': 'application/json',
 *    },
 *    factories: {
 *      post: {
 *        uri: "/posts",
 *        factory: "./factories/post",
 *      },
 *      comment: {
 *        factory: "./factories/comment",
 *        create: { post: "/comments/create" },
 *        delete: { post: "/comments/delete/{id}" },
 *        fetchId: (data) => data.result.id
 *      }
 *    }
 * }
 * ```

 * It is required to set REST API `endpoint` which is the baseURL for all API requests.
 * Factory file is expected to be passed via `factory` option.
 *
 * This Helper uses [REST](http://codecept.io/helpers/rest/) helper and accepts its configuration in "REST" section.
 * For instance, to set timeout you should add:
 *
 * ```js
 * "ApiDataFactory": {
 *    "REST": {
 *      "timeout": "100000",
 *   }
 * }
 * ```
 *
 * ### Requests
 *
 * By default to create a record ApiDataFactory will use endpoint and plural factory name:
 *
 * * create: `POST {endpoint}/{resource} data`
 * * delete: `DELETE {endpoint}/{resource}/id`
 *
 * Example (`endpoint`: `http://app.com/api`):
 *
 * * create: POST request to `http://app.com/api/users`
 * * delete: DELETE request to `http://app.com/api/users/1`
 *
 * This behavior can be configured with following options:
 *
 * * `uri`: set different resource uri. Example: `uri: account` => `http://app.com/api/account`.
 * * `create`: override create options. Expected format: `{ method: uri }`. Example: `{ "post": "/users/create" }`
 * * `delete`: override delete options. Expected format: `{ method: uri }`. Example: `{ "post": "/users/delete/{id}" }`
 *
 * Requests can also be overridden with a function which returns [axois request config](https://github.com/axios/axios#request-config).
 *
 * ```js
 * create: (data) => ({ method: 'post', url: '/posts', data }),
 * delete: (id) => ({ method: 'delete', url: '/posts', data: { id } })
 *
 * ```
 *
 * Requests can be updated on the fly by using `onRequest` function. For instance, you can pass in current session from a cookie.
 *
 * ```js
 *  onRequest: async (request) => {
 *     // using global codeceptjs instance
 *     let cookie = await codeceptjs.container.helpers('WebDriver').grabCookie('session');
 *     request.headers = { Cookie: `session=${cookie.value}` };
 *   }
 * ```
 *
 * ### Responses
 *
 * By default `I.have()` returns a promise with a created data:
 *
 * ```js
 * let client = await I.have('client');
 * ```
 *
 * Ids of created records are collected and used in the end of a test for the cleanup.
 * If you need to receive `id` instead of full response enable `returnId` in a helper config:
 *
 * ```js
 * // returnId: false
 * let clientId = await I.have('client');
 * // clientId == 1
 *
 * // returnId: true
 * let clientId = await I.have('client');
 * // client == { name: 'John', email: 'john@snow.com' }
 * ```
 *
 * By default `id` property of response is taken. This behavior can be changed by setting `fetchId` function in a factory config.
 *
 *
 * ```js
 *    factories: {
 *      post: {
 *        uri: "/posts",
 *        factory: "./factories/post",
 *        fetchId: (data) => data.result.posts[0].id
 *      }
 *    }
 * ```
 *
 *
 * ## Methods
 */
class ApiDataFactory extends Helper {
  constructor(config) {
    super(config)

    const defaultConfig = {
      cleanup: true,
      REST: {},
      factories: {},
      returnId: false,
    }
    this.config = Object.assign(defaultConfig, this.config)

    if (this.config.headers) this.config.REST.defaultHeaders = this.config.headers
    if (this.config.onRequest) this.config.REST.onRequest = this.config.onRequest
    this.restHelper = new REST(Object.assign(this.config.REST, { endpoint: this.config.endpoint }))
    this.factories = this.config.factories

    for (const factory in this.factories) {
      const factoryConfig = this.factories[factory]
      if (!factoryConfig.uri && !factoryConfig.create) {
        throw new Error(`Uri for factory "${factory}" is not defined. Please set "uri" parameter:

          "factories": {
            "${factory}": {
            "uri": ...
        `)
      }

      if (!factoryConfig.create) factoryConfig.create = { post: factoryConfig.uri }
      if (!factoryConfig.delete) factoryConfig.delete = { delete: `${factoryConfig.uri}/{id}` }

      this.factories[factory] = factoryConfig
    }

    this.created = {}
    Object.keys(this.factories).forEach(f => (this.created[f] = []))
  }

  static _checkRequirements() {
    try {
      // In ESM, dependencies are already imported at the top
      // The import will fail at module load time if dependencies are missing
      return null
    } catch (e) {
      return ['axios']
    }
  }

  _after() {
    if (!this.config.cleanup || this.config.cleanup === false) {
      return Promise.resolve()
    }
    const promises = []

    // clean up all created items
    for (const factoryName in this.created) {
      const createdItems = this.created[factoryName]
      if (!createdItems.length) continue
      this.debug(`Deleting ${createdItems.length} ${factoryName}(s)`)
      for (const id in createdItems) {
        const deletePromise = this._requestDelete(factoryName, createdItems[id])
        if (deletePromise) {
          promises.push(deletePromise.catch(err => {
            this.debugSection('Delete Error', `Failed to delete ${factoryName} with id ${createdItems[id]}: ${err.message}`)
            // Don't reject Promise.all, just log the error
            return Promise.resolve()
          }))
        }
      }
    }
    return Promise.all(promises).then(() => {
      // Clear the created items after successful cleanup
      for (const factoryName in this.created) {
        this.created[factoryName] = []
      }
      // Add a small delay to ensure file system changes propagate in Docker environments
      // This helps avoid race conditions where GET requests after DELETE don't see the changes yet
      return new Promise(resolve => setTimeout(resolve, 100))
    })
  }

  /**
   * Generates a new record using factory and saves API request to store it.
   *
   * ```js
   * // create a user
   * I.have('user');
   * // create user with defined email
   * // and receive it when inside async function
   * const user = await I.have('user', { email: 'user@user.com'});
   * // create a user with options that will not be included in the final request
   * I.have('user', { }, { age: 33, height: 55 })
   * ```
   *
   * @param {*} factory factory to use
   * @param {*} [params] predefined parameters
   * @param {*} [options] options for programmatically generate the attributes
   * @returns {Promise<*>}
   */
  async have(factory, params, options) {
    const item = await this._createItem(factory, params, options)
    this.debug(`Creating ${factory} ${JSON.stringify(item)}`)
    return this._requestCreate(factory, item)
  }

  /**
   * Generates bunch of records and saves multiple API requests to store them.
   *
   * ```js
   * // create 3 posts
   * I.haveMultiple('post', 3);
   *
   * // create 3 posts by one author
   * I.haveMultiple('post', 3, { author: 'davert' });
   *
   * // create 3 posts by one author with options
   * I.haveMultiple('post', 3, { author: 'davert' }, { publish_date: '01.01.1997' });
   * ```
   *
   * @param {*} factory
   * @param {*} times
   * @param {*} [params]
   * @param {*} [options]
   */
  haveMultiple(factory, times, params, options) {
    const promises = []
    for (let i = 0; i < times; i++) {
      promises.push(this.have(factory, params, options))
    }
    return Promise.all(promises)
  }

  async _createItem(model, data, options) {
    if (!this.factories[model]) {
      throw new Error(`Factory ${model} is not defined in config`)
    }
    let modulePath = this.factories[model].factory
    try {
      try {
        // Try to resolve the path as-is first
        await import.meta.resolve(modulePath)
      } catch (e) {
        // If not found, try relative to codecept_dir
        modulePath = path.join(store.codeceptDir, modulePath)
      }
      // check if the new syntax `export default new Factory()` is used and loads the builder, otherwise loads the module that used old syntax `module.exports = new Factory()`.
      const resolvedPath = resolveImportModulePath(modulePath)
      const module = await import(resolvedPath)
      const builder = module.default || module
      return builder.build(data, options)
    } catch (err) {
      throw new Error(`Couldn't load factory file from ${modulePath}, check that

  "factories": {
    "${model}": {
      "factory": "./path/to/factory"

points to valid factory file.
Factory file should export an object with build method.

Current file error: ${err.message}`)
    }
  }

  _fetchId(body, factory) {
    if (this.config.factories[factory].fetchId) {
      return this.config.factories[factory].fetchId(body)
    }
    return body?.id ?? body?.[factory]?.id ?? null
  }

  /**
   * Executes request to create a record in API.
   * Can be replaced from a in custom helper.
   *
   * @param {*} factory
   * @param {*} data
   */
  _requestCreate(factory, data) {
    let request = createRequestFromFunction(this.factories[factory].create, data)

    if (!request) {
      const method = Object.keys(this.factories[factory].create)[0]
      const url = this.factories[factory].create[method]
      request = {
        method,
        url,
        data,
      }
    }

    request.baseURL = this.config.endpoint

    return this.restHelper._executeRequest(request).then(resp => {
      const id = this._fetchId(resp.data, factory)
      this.created[factory].push(id)
      this.debugSection('Created', `Id: ${id}`)
      if (this.config.returnId) return id
      return resp.data
    })
  }

  /**
   * Executes request to delete a record in API
   * Can be replaced from a custom helper.
   *
   * @param {*} factory
   * @param {*} id
   */
  _requestDelete(factory, id) {
    if (!this.factories[factory].delete) return
    let request = createRequestFromFunction(this.factories[factory].delete, id)

    if (!request) {
      const method = Object.keys(this.factories[factory].delete)[0]

      const template = this.factories[factory].delete[method]
      if (template.includes('{id}') && (id === null || id === undefined)) {
        return this.debugSection('Not deleted', `${factory} was created without an id in the response`)
      }
      const url = template.replace('{id}', id)

      request = {
        method: method.toUpperCase(), // Ensure HTTP method is uppercase
        url,
      }
    }

    // Ensure method is uppercase (some servers require uppercase HTTP methods)
    if (request.method) {
      request.method = request.method.toUpperCase()
    }

    request.baseURL = this.config.endpoint

    if (request.url.match(/^undefined/)) {
      return this.debugSection('Please configure the delete request in your ApiDataFactory helper', "delete: () => ({ method: 'DELETE',  url: '/api/users' })")
    }

    this.debugSection('Deleting', `${request.method} ${request.baseURL}${request.url} (ID: ${id})`)

    return this.restHelper._executeRequest(request).then((resp) => {
      const idx = this.created[factory].indexOf(id)
      this.debugSection('Deleted Successfully', `${factory} ID: ${id}, Status: ${resp.status || 'OK'}`)
      if (idx !== -1) {
        this.created[factory].splice(idx, 1)
      }
      return resp
    }).catch(err => {
      this.debugSection('Delete Failed', `${factory} ID: ${id}, Error: ${err.message}`)
      throw err
    })
  }
}

export { ApiDataFactory as default }

function createRequestFromFunction(param, data) {
  if (typeof param !== 'function') return
  return param(data)
}
