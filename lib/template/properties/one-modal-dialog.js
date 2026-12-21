import assert from 'assert'

Property('at most one modal dialog is open').check(async ({ I }) => {
  const dialogs = await I.grabNumberOfVisibleElements({ role: 'dialog' })
  assert.ok(dialogs <= 1, `${dialogs} dialogs are open`)
})
