import assert from 'assert'

Property('Back returns to the previous URL')
  .when(step => step.name === 'goBack')
  .check(({ step, history }) => {
    const left = history.find(earlier => earlier.url === step.previousUrl && earlier.previousUrl !== earlier.url)
    if (!left) return
    assert.equal(step.url, left.previousUrl, `Back went to ${step.url} instead of ${left.previousUrl}`)
  })
