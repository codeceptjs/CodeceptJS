import { Given, Then } from '../../../../../lib/mocha/bdd.js'

Given('the background setup follows BACKGROUND_MODE', () => {
  if (process.env.BACKGROUND_MODE === 'fail') throw new Error('background setup failed')
})

Then('the scenario body runs', () => {})
