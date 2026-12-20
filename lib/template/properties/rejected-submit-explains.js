import assert from 'assert'

const isRejected = response => ['POST', 'PUT', 'PATCH'].includes(response.method) && response.status >= 400 && response.status < 500 && ![401, 403].includes(response.status)

Property('a rejected submit explains what is wrong')
  .when(step => step.responses.some(isRejected))
  .check(async ({ I, step }) => {
    const rejected = step.responses.find(isRejected)
    const alerts = await I.grabNumberOfVisibleElements({ role: 'alert' })
    const invalid = await I.grabNumberOfVisibleElements('[aria-invalid="true"]')
    assert.ok(alerts + invalid > 0, `${rejected.method} ${rejected.path} returned ${rejected.status} but the page shows no error`)
  })
