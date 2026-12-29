import { expectElement } from '../../../lib/els.js'

Property('an open settings dialog is visible')
  .when(({ I }) => I.grabWebElements('#settings:not([hidden])'))
  .check(({ when: dialog }) => expectElement(dialog, el => el.isVisible()))
