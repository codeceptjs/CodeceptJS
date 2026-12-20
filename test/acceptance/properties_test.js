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
})

Scenario('a tab list that selects two tabs', async ({ I }) => {
  I.amOnPage('/properties/tabs')
  await I.click('Advanced')
  assert.ok(violated('exactly one tab is selected per tab list'))
  assert.ok(!violated('clicking a tab selects it'))
})

Scenario('a form rejected without a message', async ({ I }) => {
  I.amOnPage('/properties/submit')
  I.fillField('Email', 'miles@davis.com')
  await I.click('Register')
  assert.ok(violated('a rejected submit explains what is wrong'))
})

Scenario('a Save request that fails', async ({ I }) => {
  I.amOnPage('/properties/save')
  I.click('Save')
  I.see('Project')
  await I.wait(1)
  assert.ok(violated('Save sends a successful request'))
  assert.ok(violated('API calls do not fail with 5xx'))
})
