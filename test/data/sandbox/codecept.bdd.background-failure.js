export const config = {
  tests: './*_no_test.js',
  timeout: 10000,
  output: './output',
  helpers: {},
  gherkin: {
    features: './features_background_failure/*.feature',
    steps: ['./features_background_failure/step_definitions/steps.js'],
  },
  include: {},
  bootstrap: false,
  mocha: {},
  plugins: {
    captureTerminalEvents: {
      require: './support/capture_terminal_events.js',
      enabled: true,
    },
  },
  name: 'sandbox',
}
