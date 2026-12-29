import { expect } from 'chai'
import REST from '../../../lib/helper/REST.js'
import Secret, { secret } from '../../../lib/secret.js'

describe('REST secrets', () => {
  let I
  let sent
  let printed

  beforeEach(() => {
    printed = []
    I = new REST({ endpoint: 'http://localhost', printCurl: true })
    I.debugSection = (section, message) => printed.push(`${section}: ${message}`)
    I.axios = async request => {
      sent = request
      return { status: 200, data: {} }
    }
    I.axios.defaults = {}
  })

  const expectHidden = () => {
    const output = printed.join('\n')
    expect(output).to.include('*****')
    expect(output).not.to.include('123456')
  }

  it('should send the value of a secret field', async () => {
    await I.sendPostRequest('/login', secret({ name: 'davert', password: '123456' }, 'password'))
    expect(sent.data).to.eql({ name: 'davert', password: '123456' })
    expectHidden()
  })

  it('should send the value of a secret inside an object', async () => {
    await I.sendPutRequest('/login', { name: 'davert', password: secret('123456') })
    expect(sent.data).to.eql({ name: 'davert', password: '123456' })
    expectHidden()
  })

  it('should send the value of a nested secret', async () => {
    await I.sendPatchRequest('/login', { users: [{ password: secret('123456') }], account: { token: secret(123456) } })
    expect(sent.data).to.eql({ users: [{ password: '123456' }], account: { token: 123456 } })
    expectHidden()
  })

  it('should send a secret string as it is', async () => {
    await I.sendPostRequest('/login', secret('password=123456'))
    expect(sent.data).to.equal('password=123456')
    expect(sent.headers['Content-Type']).to.equal('application/x-www-form-urlencoded')
    expectHidden()
  })

  it('should hide a secret header', async () => {
    I.haveRequestHeaders({ 'X-Token': secret('123456') })
    await I.sendGetRequest('/user')
    expect(`${sent.headers['X-Token']}`).to.equal('123456')
    expectHidden()
  })

  it('should not change the payload of the test', async () => {
    const payload = { password: secret('123456') }
    await I.sendPostRequest('/login', payload)
    expect(payload.password).to.be.instanceOf(Secret)
  })

  it('should hide a secret bearer token', async () => {
    I.amBearerAuthenticated(secret('123456'))
    await I.sendGetRequest('/user')
    expect(sent.headers.Authorization).to.equal('Bearer 123456')
    expect(printed.filter(line => line.includes('*****'))).to.have.length(2)
    expectHidden()
  })

  it('should pass the secrets to onRequest and print what it sets', async () => {
    let received
    I.options.onRequest = request => {
      received = request.data
      request.data = { name: 'changed' }
    }
    await I.sendPostRequest('/login', { password: secret('123456') })
    expect(received.password).to.be.instanceOf(Secret)
    expect(sent.data).to.eql({ name: 'changed' })
    for (const line of printed.slice(0, 2)) expect(line).to.include('changed')
    expect(printed.join()).not.to.include('123456')
  })

  it('should print the headers and fields added in onRequest', async () => {
    I.options.onRequest = request => {
      request.headers.auth = 'added header'
      request.data.x = 'added field'
    }
    await I.sendPostRequest('/login', { password: secret('123456') })
    expect(sent.headers.auth).to.equal('added header')
    expect(sent.data).to.eql({ password: '123456', x: 'added field' })
    for (const line of printed.slice(0, 2)) expect(line).to.include('added header').and.to.include('added field')
    expectHidden()
  })

  it('should hide the secrets when onRequest copies the data', async () => {
    I.options.onRequest = request => {
      request.data = { ...request.data, ts: 1 }
    }
    for (const payload of [{ password: secret('123456') }, secret({ password: '123456' }, 'password')]) {
      await I.sendPostRequest('/login', payload)
      expect(sent.data).to.eql({ password: '123456', ts: 1 })
    }
    expectHidden()
  })

  it('should send null, arrays and other objects as they are', async () => {
    for (const payload of [null, [1, 'two', null], new Date(0), new URLSearchParams('a=1'), Buffer.from('text')]) {
      await I.sendPostRequest('/data', payload)
      expect(sent.data).to.eql(payload)
    }
    expect(sent.data).to.be.instanceOf(Buffer)
  })
})
