import assert from 'assert'

let loadingSteps = 0

Property('loading does not get stuck').check(async ({ I, history }) => {
  if (!history.steps.length) loadingSteps = 0
  const progress = await I.grabNumberOfVisibleElements({ role: 'progressbar' })
  const busy = await I.grabNumberOfVisibleElements('[aria-busy="true"]')
  loadingSteps = progress + busy ? loadingSteps + 1 : 0
  assert.ok(loadingSteps < 3, `loading indicator is still visible after ${loadingSteps} steps`)
})
