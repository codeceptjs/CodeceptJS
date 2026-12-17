Feature('VCR')

const expected = process.env.VCR_EXPECT || 'live'

Scenario('page data comes through the cassette', ({ I }) => {
  I.amOnPage('/')
  I.waitForText(`${expected} value`, 5, '#value')
  I.waitForText(`${expected} echoed`, 5, '#echo')
  I.waitForText(`${expected} target`, 5, '#redirected')
  I.waitForText('cookie kept', 5, '#cookie')
})
