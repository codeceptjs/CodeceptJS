import { expectAnyElement } from 'codeceptjs/els'

Property('every dialog offers Close or Cancel')
  .when(({ I }) => I.grabWebElements({ role: 'dialog' }))
  .check(({ when: dialog }) => expectAnyElement(dialog, 'button', async button => /close|cancel/i.test(`${await button.getText()} ${await button.getAttribute('aria-label')}`)))
