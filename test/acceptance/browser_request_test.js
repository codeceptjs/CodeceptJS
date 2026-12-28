import assert from 'assert'

Feature('BrowserRequest')

const bodyHelpers = '@Playwright @Puppeteer @WebDriverIO @Lightpanda @Moli @BloodBrowser'
const mockingHelpers = `${bodyHelpers} @Kitesurf`
const allHelpers = `${mockingHelpers} @Obscura`

Before(({ I }) => {
  I.amOnPage('/properties/save')
})

Scenario(`checks requests while the next steps run ${allHelpers}`, ({ I }) => {
  I.click('Save')
  I.seeRequest('POST', '/properties/save')
  I.seeResponse('POST', '/properties/save', 500)
  I.dontSeeRequest('DELETE', '/properties/*')
  I.see('Project')
})

Scenario(`waits for requests ${allHelpers}`, async ({ I }) => {
  I.click('Save')
  await I.waitForRequest('POST', '/properties/save')
  const { status, data } = await I.waitForResponse('POST', '/properties/save')
  assert.equal(status, 500)
  assert.deepEqual(data, {})
  const requests = await I.grabRequests('POST', '/properties/*')
  assert.equal(requests.length, 1)
})

Scenario(`sends requests from the page ${allHelpers}`, async ({ I }) => {
  const { status, data } = await I.sendRequest('POST', '/properties/save', { name: 'Acme' })
  assert.equal(status, 500)
  assert.deepEqual(data, {})
})

Scenario(`mocks requests ${mockingHelpers}`, ({ I }) => {
  I.mockRequest('POST', '/properties/save', 201, { id: 1 })
  I.click('Save')
  I.seeResponse('POST', '/properties/save', 201)
})

Scenario(`checks the body of a request ${bodyHelpers}`, ({ I }) => {
  I.click('Save')
  I.seeRequest({ method: 'POST', url: '/properties/save', body: { name: 'Acme' } })
})
