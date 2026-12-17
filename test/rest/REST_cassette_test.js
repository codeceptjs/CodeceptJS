import { expect } from 'chai'
import http from 'http'
import fs from 'fs'
import os from 'os'
import path from 'path'

import REST from '../../lib/helper/REST.js'
import GraphQL from '../../lib/helper/GraphQL.js'
import Cassette from '../../lib/helper/network/cassette.js'

function startServer() {
  const hits = []
  const server = http.createServer((req, res) => {
    let body = ''
    req.on('data', chunk => (body += chunk))
    req.on('end', () => {
      hits.push(`${req.method} ${req.url}`)
      res.setHeader('content-type', 'application/json')
      if (req.url.startsWith('/api/users/404')) {
        res.statusCode = 404
        return res.end(JSON.stringify({ error: 'not found' }))
      }
      if (req.url === '/graphql') {
        const { variables } = JSON.parse(body)
        return res.end(JSON.stringify({ data: { user: { id: variables.id, name: `user ${variables.id}` } } }))
      }
      if (req.method === 'POST') {
        res.statusCode = 201
        return res.end(JSON.stringify({ created: JSON.parse(body), at: hits.length }))
      }
      res.end(JSON.stringify({ path: req.url, at: hits.length }))
    })
  })
  return new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve({ server, hits, url: `http://127.0.0.1:${server.address().port}` })))
}

const stop = server => new Promise(resolve => {
  server.closeAllConnections?.()
  server.close(() => resolve())
})

describe('REST and GraphQL with a cassette', function () {
  this.timeout(20000)
  let tmpDir
  let file

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'codeceptjs-rest-cassette-'))
    file = path.join(tmpDir, 'suite', 'test.har')
  })

  afterEach(() => fs.rmSync(tmpDir, { recursive: true, force: true }))

  it('records GET, POST and 404, then replays them with the server stopped', async () => {
    const { server, hits, url } = await startServer()
    const I = new REST({ endpoint: url })

    const recording = new Cassette(file, { match: '**/api/**' })
    I._useCassette(recording, 'record')
    const get = await I.sendGetRequest('/api/users?page=2&sort=name')
    const post = await I.sendPostRequest('/api/users', { name: 'john' })
    const missing = await I.sendGetRequest('/api/users/404')
    const outside = await I.sendGetRequest('/health')
    I._useCassette(null)
    recording.save()
    await stop(server)

    expect(hits).to.deep.equal(['GET /api/users?page=2&sort=name', 'POST /api/users', 'GET /api/users/404', 'GET /health'])
    expect(recording.entries).to.have.length(3)
    expect(get.data).to.deep.equal({ path: '/api/users?page=2&sort=name', at: 1 })
    expect(post.status).to.equal(201)
    expect(missing.status).to.equal(404)
    expect(outside.status).to.equal(200)

    const replayer = new REST({ endpoint: 'http://127.0.0.1:1' })
    replayer._useCassette(Cassette.load(file, { match: '**/api/**' }), 'replay')

    const replayedGet = await replayer.sendGetRequest('/api/users?sort=name&page=2')
    expect(replayedGet.status).to.equal(200)
    expect(replayedGet.data).to.deep.equal(get.data)
    expect(replayedGet.headers['content-type']).to.equal('application/json')

    const replayedPost = await replayer.sendPostRequest('/api/users', { name: 'john' })
    expect(replayedPost.status).to.equal(201)
    expect(replayedPost.data).to.deep.equal(post.data)

    const replayedMissing = await replayer.sendGetRequest('/api/users/404')
    expect(replayedMissing.status).to.equal(404)
    expect(replayedMissing.data).to.deep.equal({ error: 'not found' })

    let rawError
    try {
      await replayer.axios.get('http://127.0.0.1:1/api/users/404')
    } catch (err) {
      rawError = err
    }
    expect(rawError.response.status).to.equal(404)
    expect(rawError.message).to.equal('Request failed with status code 404')

    let missError
    try {
      await replayer.sendPostRequest('/api/users', { name: 'other' })
    } catch (err) {
      missError = err
    }
    expect(missError, 'a request missing from the cassette must fail').to.exist
    expect(missError.message).to.include('No cassette entry for POST http://127.0.0.1:1/api/users')
    expect(missError.response).to.be.undefined

    let networkError
    try {
      await replayer.sendGetRequest('/health')
    } catch (err) {
      networkError = err
    }
    expect(networkError.code).to.equal('ECONNREFUSED')
  })

  it('sends requests to the network after the cassette is removed', async () => {
    const { server, hits, url } = await startServer()
    const I = new REST({ endpoint: url })
    const cassette = new Cassette(file, { match: '**/api/**' })
    cassette.record({ method: 'GET', url: `${url}/api/users` }, { status: 200, headers: { 'content-type': 'application/json' }, body: '{"from":"cassette"}' })
    I._useCassette(cassette, 'replay')
    expect((await I.sendGetRequest('/api/users')).data).to.deep.equal({ from: 'cassette' })
    I._useCassette(null)
    expect((await I.sendGetRequest('/api/users')).data).to.deep.equal({ path: '/api/users', at: 1 })
    expect(hits).to.deep.equal(['GET /api/users'])
    await stop(server)
  })

  it('records and replays GraphQL queries by their body', async () => {
    const { server, url } = await startServer()
    const query = 'query ($id: ID!) { user(id: $id) { id name } }'
    const I = new GraphQL({ endpoint: `${url}/graphql` })
    const recording = new Cassette(file, { match: '**/graphql' })
    I._useCassette(recording, 'record')
    await I.sendQuery(query, { id: 1 })
    await I.sendQuery(query, { id: 2 })
    I._useCassette(null)
    recording.save()
    await stop(server)

    const replayer = new GraphQL({ endpoint: `${url}/graphql` })
    replayer._useCassette(Cassette.load(file, { match: '**/graphql' }), 'replay')
    expect((await replayer.sendQuery(query, { id: 2 })).data).to.deep.equal({ data: { user: { id: 2, name: 'user 2' } } })
    expect((await replayer.sendQuery(query, { id: 1 })).data).to.deep.equal({ data: { user: { id: 1, name: 'user 1' } } })
    let missError
    try {
      await replayer.sendQuery(query, { id: 3 })
    } catch (err) {
      missError = err
    }
    expect(missError.message).to.include('No cassette entry for POST')
  })
})
