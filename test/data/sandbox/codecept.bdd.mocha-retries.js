export const config = {
  tests: './features_mocha_retries/*_test.js',
  output: './output',
  helpers: {},
  gherkin: {
    features: './features_mocha_retries/*.feature',
    steps: ['./features_mocha_retries/step_definitions/steps.js'],
  },
  include: {},
  bootstrap: false,
  mocha: {
    retries: 2,
  },
  name: 'sandbox',
}
