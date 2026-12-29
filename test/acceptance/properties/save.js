import assert from 'assert'

const save = ({ step }) => step.name === 'click' && String(step.args[0]).includes('Save')

Property('Save sends a successful request')
  .when(save)
  .before(context => save(context) && { response: context.helper.page.waitForResponse(r => ['POST', 'PUT', 'PATCH'].includes(r.request().method()), { timeout: 5000 }).catch(err => err) })
  .async()
  .check(async ({ before }) => {
    const res = await before.response
    assert.ok(!(res instanceof Error), 'Save sent no request')
    assert.ok(res.ok(), `${res.request().method()} ${res.url()} returned ${res.status()}`)
  })
