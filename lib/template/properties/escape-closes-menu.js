Property('Escape closes an open menu')
  .when(step => step.name === 'pressKey' && step.args[0] === 'Escape')
  .before(async ({ I }) => ({
    menus: await I.grabNumberOfVisibleElements({ role: 'menu' }),
    listboxes: await I.grabNumberOfVisibleElements({ role: 'listbox' }),
  }))
  .check(({ I, before }) => {
    if (before.menus) I.dontSeeElement({ role: 'menu' })
    if (before.listboxes) I.dontSeeElement({ role: 'listbox' })
  })
