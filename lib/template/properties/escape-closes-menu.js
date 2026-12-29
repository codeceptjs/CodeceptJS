const escape = ({ step }) => step.name === 'pressKey' && step.args[0] === 'Escape'

Property('Escape closes an open menu')
  .when(escape)
  .before(async context => escape(context) && {
    menus: await context.I.grabNumberOfVisibleElements({ role: 'menu' }),
    listboxes: await context.I.grabNumberOfVisibleElements({ role: 'listbox' }),
  })
  .check(({ I, before }) => {
    if (before.menus) I.dontSeeElement({ role: 'menu' })
    if (before.listboxes) I.dontSeeElement({ role: 'listbox' })
  })
