import { expect } from 'chai'
import REST from '../../../lib/helper/REST.js'

// Replaces axios with a function that records each request instead of sending it
function captureRequests(helper) {
  const requests = []
  const fakeAxios = async request => {
    requests.push(request)
    return { status: 200, data: {} }
  }
  fakeAxios.defaults = {}
  helper.axios = fakeAxios
  return requests
}

describe('REST #maxUploadFileSize', () => {
  it('should turn maxUploadFileSize in MB into the axios limits in bytes', () => {
    const I = new REST({ endpoint: 'http://localhost', maxUploadFileSize: 2 })

    expect(I.options.maxContentLength).to.equal(2 * 1024 * 1024)
    expect(I.options.maxBodyLength).to.equal(2 * 1024 * 1024)
  })

  for (const method of ['sendPostRequest', 'sendPatchRequest', 'sendPutRequest']) {
    it(`should pass the limits to the request of ${method}`, async () => {
      const I = new REST({ endpoint: 'http://localhost', maxUploadFileSize: 2 })
      const requests = captureRequests(I)

      await I[method]('/upload', { name: 'file' })

      expect(requests).to.have.length(1)
      expect(requests[0].maxContentLength).to.equal(2 * 1024 * 1024)
      expect(requests[0].maxBodyLength).to.equal(2 * 1024 * 1024)
    })
  }

  it('should not set any limit without maxUploadFileSize', async () => {
    const I = new REST({ endpoint: 'http://localhost' })
    const requests = captureRequests(I)

    await I.sendPostRequest('/upload', { name: 'file' })

    expect(requests[0]).to.not.have.property('maxContentLength')
    expect(requests[0]).to.not.have.property('maxBodyLength')
  })
})
