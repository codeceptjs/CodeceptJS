import assert from 'assert'

Property('no console errors').check(async ({ I }) => {
  const logs = await I.grabBrowserLogs()
  const error = logs.find(log => log.type() === 'error')
  assert.ok(!error, `console error: ${error?.text()}`)
})
