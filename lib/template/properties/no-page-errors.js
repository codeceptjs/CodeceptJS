import assert from 'assert'

Property('no uncaught page errors').check(({ step }) => {
  const [error] = step.pageErrors
  assert.ok(!error, `uncaught page error: ${error?.message}`)
})
