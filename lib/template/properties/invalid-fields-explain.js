import assert from 'assert'

Property('invalid fields explain why').check(async ({ I }) => {
  if (!(await I.grabNumberOfVisibleElements('[aria-invalid="true"]'))) return
  I.dontSeeElement('[aria-invalid="true"]:not([aria-describedby]):not([aria-errormessage])')
  const ids = await I.grabAttributeFromAll('[aria-invalid="true"]', 'aria-describedby')
  for (const id of ids.flatMap(value => (value || '').split(/\s+/)).filter(Boolean)) {
    const text = await I.grabTextFrom(`[id="${id}"]`)
    assert.ok(text.trim(), `error message #${id} of an invalid field is empty`)
  }
})
