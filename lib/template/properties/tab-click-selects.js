import assert from 'assert'

Property('clicking a tab selects it')
  .when(step => step.name === 'click' && step.element?.attrs?.role === 'tab')
  .check(async ({ I, step }) => {
    const selected = await I.grabAttributeFrom({ role: 'tab', name: step.element.text }, 'aria-selected')
    assert.equal(selected, 'true', `tab "${step.element.text}" is not selected after click`)
  })
