import assert from 'assert'

const isApi = response => ['xhr', 'fetch'].includes(response.resourceType)

Property('API calls do not fail with 5xx')
  .when(step => step.responses.some(isApi))
  .check(({ step }) => {
    const failed = step.responses.find(response => isApi(response) && response.status >= 500)
    assert.ok(!failed, `${failed?.method} ${failed?.path} returned ${failed?.status}`)
  })
