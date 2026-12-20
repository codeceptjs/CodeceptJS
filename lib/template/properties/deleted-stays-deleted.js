import assert from 'assert'

const isLoaded = response => response.method === 'GET' && response.ok

Property('a deleted resource stays deleted')
  .when(step => step.responses.some(isLoaded))
  .check(({ step, history }) => {
    const deleted = history.steps.flatMap(earlier => earlier.responses).filter(response => response.method === 'DELETE' && response.ok)
    const found = step.responses.find(response => isLoaded(response) && deleted.some(gone => gone.url === response.url))
    assert.ok(!found, `${found?.path} was deleted earlier but is loaded again`)
  })
