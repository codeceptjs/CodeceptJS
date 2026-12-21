Property('Escape closes an open dialog')
  .when(step => step.name === 'pressKey' && step.args[0] === 'Escape')
  .before(async ({ I }) => ({ dialogs: await I.grabNumberOfVisibleElements({ role: 'dialog' }) }))
  .check(({ I, before }) => {
    if (!before.dialogs) return
    I.dontSeeElement({ role: 'dialog' })
  })
