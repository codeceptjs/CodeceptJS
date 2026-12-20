import assert from 'assert'

Property('page loads do not fail with 5xx')
  .when(step => step.responses.some(response => response.resourceType === 'document'))
  .check(({ step }) => {
    const failed = step.responses.find(response => response.resourceType === 'document' && response.status >= 500)
    assert.ok(!failed, `${failed?.method} ${failed?.path} returned ${failed?.status}`)
  })
