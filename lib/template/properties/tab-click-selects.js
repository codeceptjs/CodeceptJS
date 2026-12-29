import { expectElement } from 'codeceptjs/els'

Property('clicking a tab selects it')
  .when(({ step }) => step.name === 'click' && step.element?.attrs?.role === 'tab' && step.element)
  .check(({ when: tab }) => expectElement(tab, async el => (await el.getAttribute('aria-selected')) === 'true'))
