import { expectAllElements } from 'codeceptjs/els'

const invalid = '[aria-invalid="true"]'
const hasErrorText = el => `${el.getAttribute('aria-describedby')} ${el.getAttribute('aria-errormessage')}`.split(/\s+/).some(id => document.getElementById(id)?.textContent.trim())

Property('invalid fields explain why')
  .when(async ({ I }) => (await I.grabNumberOfVisibleElements(invalid)) > 0)
  .check(() => expectAllElements(invalid, field => field.evaluate(hasErrorText)))
