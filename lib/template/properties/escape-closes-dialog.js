const escape = ({ step }) => step.name === 'pressKey' && step.args[0] === 'Escape'

Property('Escape closes an open dialog')
  .when(escape)
  .before(async context => escape(context) && { dialogs: await context.I.grabNumberOfVisibleElements({ role: 'dialog' }) })
  .check(({ I, before }) => before.dialogs && I.dontSeeElement({ role: 'dialog' }))
