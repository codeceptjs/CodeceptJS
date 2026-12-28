import { expect } from 'chai'
import fs from 'fs'
import os from 'os'
import path from 'path'
import ApiDataFactory from '../../../lib/helper/ApiDataFactory.js'
import GraphQLDataFactory from '../../../lib/helper/GraphQLDataFactory.js'
import store from '../../../lib/store.js'

const esm = 'export default { build: data => ({ name: "john", ...data }) }'
const cjs = 'module.exports = { build: data => ({ name: "john", ...data }) }'

describe('factory files of data factories', () => {
  let dir
  let codeceptDir

  before(() => {
    codeceptDir = store.codeceptDir
    dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'factories-')))
    store.codeceptDir = dir
    fs.mkdirSync(path.join(dir, 'factories'))
    fs.mkdirSync(path.join(dir, 'node_modules/shared-factory'), { recursive: true })
    fs.writeFileSync(path.join(dir, 'package.json'), '{ "type": "module" }')
    fs.writeFileSync(path.join(dir, 'factories/user.js'), esm)
    fs.writeFileSync(path.join(dir, 'factories/module.mjs'), esm)
    fs.writeFileSync(path.join(dir, 'factories/common.cjs'), cjs)
    fs.writeFileSync(path.join(dir, 'node_modules/shared-factory/package.json'), '{ "main": "index.js" }')
    fs.writeFileSync(path.join(dir, 'node_modules/shared-factory/index.js'), cjs)
  })

  after(() => {
    store.codeceptDir = codeceptDir
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const createWithApi = async factory => {
    const I = new ApiDataFactory({ endpoint: 'http://localhost', factories: { user: { factory, uri: '/users' } } })
    I.restHelper._executeRequest = async request => ({ data: request.data })
    return I.have('user', { age: 30 })
  }

  const createWithGraphQL = async factory => {
    const I = new GraphQLDataFactory({ endpoint: 'http://localhost', factories: { createUser: { factory, query: 'mutation' } } })
    I.graphqlHelper.sendMutation = async (query, variables) => ({ data: { data: { createUser: variables } } })
    return I.mutateData('createUser', { age: 30 })
  }

  for (const [helper, create] of Object.entries({ ApiDataFactory: createWithApi, GraphQLDataFactory: createWithGraphQL })) {
    describe(helper, () => {
      for (const file of ['./factories/user', './factories/user.js', 'factories/user', './factories/module', './factories/common', './factories/common.cjs', 'shared-factory']) {
        it(`should load ${file}`, async () => {
          expect(await create(file)).to.eql({ name: 'john', age: 30 })
        })
      }

      it('should load an absolute path', async () => {
        expect(await create(path.join(dir, 'factories/user.js'))).to.eql({ name: 'john', age: 30 })
      })

      it('should report a file that does not exist', async () => {
        let error
        await create('./factories/missing').catch(err => (error = err))
        expect(error.message).to.include("Couldn't load factory file from ./factories/missing")
        expect(error.message).to.include('Cannot find module')
      })
    })
  }
})
