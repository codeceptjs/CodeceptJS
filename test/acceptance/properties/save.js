import assert from 'assert'

Property('Save sends a successful request')
  .when(step => step.name === 'click' && String(step.args[0]).includes('Save'))
  .before(({ helper }) => ({ response: helper.page.waitForResponse(r => ['POST', 'PUT', 'PATCH'].includes(r.request().method()), { timeout: 5000 }).catch(err => err) }))
  .async()
  .check(async ({ before }) => {
    const res = await before.response
    assert.ok(!(res instanceof Error), 'Save sent no request')
    assert.ok(res.ok(), `${res.request().method()} ${res.url()} returned ${res.status()}`)
  })
