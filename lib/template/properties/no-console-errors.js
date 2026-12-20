import assert from 'assert'

Property('no console errors').check(({ step }) => {
  const [message] = step.consoleErrors
  assert.ok(!message, `console error: ${message}`)
})
