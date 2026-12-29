import assert from 'assert'
import { properties } from '../../lib/property.js'

Feature('Properties')

function violated(name) {
  return properties.violations.some(violation => violation.property === name)
}

Scenario('a modal that ignores Escape', async ({ I }) => {
  I.amOnPage('/properties/modal')
  I.click('Open settings')
  await I.pressKey('Escape')
  assert.ok(violated('Escape closes an open dialog'))
  assert.ok(!violated('every dialog offers Close or Cancel'))
  assert.ok(properties.coverage['every dialog offers Close or Cancel'].passed > 0)
})

Scenario('a tab list that selects two tabs', async ({ I }) => {
  I.amOnPage('/properties/tabs')
  await I.click('Advanced')
  assert.ok(violated('exactly one tab is selected per tab list'))
  assert.ok(!violated('clicking a tab selects it'))
})

Scenario('a Save request that fails', async ({ I }) => {
  I.amOnPage('/properties/save')
  I.click('Save')
  I.see('Project')
  await I.wait(1)
  assert.ok(violated('Save sends a successful request'))
})

Scenario('a dialog without Close and a field without an error message', async ({ I }) => {
  I.amOnPage('/properties/form')
  await I.click('Submit')
  const messages = properties.violations.map(violation => `${violation.property}: ${violation.message}`)
  assert.ok(messages.some(message => message.startsWith('every dialog offers Close or Cancel: #1:')), messages.join('\n'))
  assert.ok(messages.some(message => message.startsWith('invalid fields explain why:') && message.includes('element #2 of')), messages.join('\n'))
})
