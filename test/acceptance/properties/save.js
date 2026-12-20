import assert from 'assert'

Property('Save sends a successful request')
  .when(step => step.name === 'click' && step.element?.text?.includes('Save'))
  .async()
  .timeout(5000)
  .check(async ({ step }) => {
    const response = await step.waitForResponse({ method: ['POST', 'PUT', 'PATCH'] })
    assert.ok(response.ok, `${response.method} ${response.path} returned ${response.status}`)
  })
