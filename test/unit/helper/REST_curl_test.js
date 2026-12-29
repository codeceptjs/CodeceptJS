import { expect } from 'chai'
import REST from '../../../lib/helper/REST.js'

describe('REST printCurl', () => {
  let I
  let curl

  beforeEach(() => {
    I = new REST({ endpoint: 'http://localhost', printCurl: true })
    I.debugSection = (section, message) => {
      if (section === 'CURL Request') curl = message
    }
    I.axios = async () => ({ status: 200, data: {} })
    I.axios.defaults = {}
  })

  it('should print a request with a json payload', async () => {
    await I.sendPostRequest('/user', { name: 'john' })
    expect(curl).to.equal(`curl --location --request POST 'http://localhost/user' -H 'Content-Type: application/json' --data-raw '{"name":"john"}'`)
  })

  it('should print a form urlencoded payload as it is sent', async () => {
    await I.sendPostRequest('/user', 'name=john&age=30')
    expect(curl).to.equal(`curl --location --request POST 'http://localhost/user' -H 'Content-Type: application/x-www-form-urlencoded' --data-raw 'name=john&age=30'`)
  })

  it('should not let curl read a payload that starts with @ from a file', async () => {
    await I.sendPostRequest('/user', '@handle says hi')
    expect(curl).to.match(/ --data-raw '@handle says hi'$/)
  })

  it('should print one content type when the test sets it', async () => {
    await I.sendPostRequest('/user', { name: 'john' }, { 'content-type': 'application/vnd.api+json' })
    expect(curl.match(/content-type/gi)).to.have.length(1)
  })

  it('should quote the url, headers and payload for a shell', async () => {
    await I.sendPostRequest('/user?a=1&b=2', { name: "O'Neil" }, { 'X-Name': 'say "hi" $HOME' })
    expect(curl).to.include(`'http://localhost/user?a=1&b=2'`)
    expect(curl).to.include(`-H 'X-Name: say "hi" $HOME'`)
    expect(curl).to.include(`--data-raw '{"name":"O'\\''Neil"}'`)
  })

  it('should print a request without a payload', async () => {
    await I.sendGetRequest('/user')
    expect(curl).to.equal(`curl --location --request GET 'http://localhost/user'`)
  })
})
