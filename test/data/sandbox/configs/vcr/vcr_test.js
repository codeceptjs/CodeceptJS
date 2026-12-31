Feature('VCR')

const expected = process.env.VCR_EXPECT || 'live'
const backend = process.env.VCR_LABEL || 'live'

Scenario('page data comes through the cassette', ({ I }) => {
  I.amOnPage('/')
  I.waitForText(`${expected} value`, 5, '#value')
  I.waitForText(`${expected} echoed`, 5, '#echo')
  I.waitForText(`${expected} target`, 5, '#redirected')
  I.waitForText('cookie kept', 5, '#cookie')
})

Scenario('goes live after the first POST', { vcr: { liveAfter: 'POST /api/items' } }, ({ I }) => {
  I.amOnPage('/items')
  I.waitForText(`${expected} seed`, 5, '#items')
  I.click('#add')
  I.waitForText(`${backend} seed, ${backend} added`, 5, '#items')
})

Scenario('messages of a socket come through the cassette', { vcr: { websocket: true } }, ({ I }) => {
  I.amOnPage('/socket')
  I.waitForText(`${expected} text`, 5, '#text')
  I.waitForText(`${expected} bytes`, 5, '#binary')
  I.dontSee('answer', '#answer')
  I.click('#ask')
  I.waitForText(`${expected} answer`, 5, '#answer')
})

Scenario('uses no cassette when a scenario opts out', { vcr: false }, ({ I }) => {
  I.amOnPage('/items')
  I.waitForText(`${backend} seed`, 5, '#items')
})
