import { expect } from 'chai'
import path from 'path'
import { fileURLToPath } from 'url'
import ApiDataFactory from '../../../lib/helper/ApiDataFactory.js'

const factory = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../data/rest/posts_factory.js')

describe('ApiDataFactory ids', () => {
  let requests

  const createAndCleanUp = async (response, config = {}) => {
    requests = []
    const I = new ApiDataFactory({ endpoint: 'http://localhost', factories: { post: { factory, uri: '/posts', ...config } } })
    I.restHelper._executeRequest = async request => {
      requests.push(`${request.method.toUpperCase()} ${request.url}`)
      return { status: 200, data: response }
    }
    await I.have('post')
    await I._after()
  }

  it('should delete a record by its id', async () => {
    await createAndCleanUp({ id: 7 })
    expect(requests).to.eql(['POST /posts', 'DELETE /posts/7'])
  })

  it('should delete a record by the id in the property of the factory', async () => {
    await createAndCleanUp({ post: { id: 'abc' } })
    expect(requests).to.eql(['POST /posts', 'DELETE /posts/abc'])
  })

  it('should delete a record with the id 0', async () => {
    await createAndCleanUp({ id: 0 })
    expect(requests).to.eql(['POST /posts', 'DELETE /posts/0'])
  })

  for (const response of [{ error: 'invalid' }, '', null]) {
    it(`should not send a delete request after the response ${JSON.stringify(response)}`, async () => {
      await createAndCleanUp(response)
      expect(requests).to.eql(['POST /posts'])
    })
  }

  it('should send a delete request that does not need an id', async () => {
    await createAndCleanUp({}, { delete: { delete: '/posts/last' } })
    expect(requests).to.eql(['POST /posts', 'DELETE /posts/last'])
    await createAndCleanUp({}, { delete: () => ({ method: 'delete', url: '/posts/all' }) })
    expect(requests).to.eql(['POST /posts', 'DELETE /posts/all'])
  })
})
