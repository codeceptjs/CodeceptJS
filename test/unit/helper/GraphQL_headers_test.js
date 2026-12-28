import { expect } from 'chai'
import GraphQL from '../../../lib/helper/GraphQL.js'

describe('GraphQL headers', () => {
  let I
  let sent

  beforeEach(() => {
    I = new GraphQL({ endpoint: 'http://localhost/graphql', defaultHeaders: { 'X-Test': 'test' } })
    I.debugSection = () => {}
    I.axios = async request => {
      sent = request
      return { status: 200, data: {} }
    }
    I.axios.defaults = {}
  })

  it('should send the headers of the test with all its requests', async () => {
    I._before()
    I.amBearerAuthenticated('token')
    await I.sendQuery('{ user { id } }')
    await I.sendMutation('mutation { deleteUser(id: 1) }')
    expect(sent.headers).to.include({ 'X-Test': 'test', Authorization: 'Bearer token' })
  })

  it('should not send the headers of a test with the requests of the next test', async () => {
    I._before()
    I.haveRequestHeaders({ 'X-Test': 'changed', 'X-User': 'admin' })
    I.amBearerAuthenticated('token')

    I._before()
    await I.sendQuery('{ user { id } }')
    expect(sent.headers).to.eql({ 'X-Test': 'test', 'Content-Type': 'application/json' })
  })
})
