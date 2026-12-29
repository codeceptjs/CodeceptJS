import { config as playwright } from './codecept.Playwright.js'

export const config = {
  ...playwright,
  tests: './properties_test.js',
  grep: undefined,
  name: 'acceptance-properties',
  gherkin: undefined,
  plugins: {
    ...playwright.plugins,
    properties: {
      enabled: true,
      specs: ['./properties/*.js', '../../lib/template/properties/*.js'],
      steps: ['amOnPage', 'click', 'fillField', 'pressKey'],
    },
  },
}
