import './heal.js'

export const config = {
  tests: './*_test.js',
  output: './output',
  helpers: {
    CustomHelper: {
      require: './custom_helper.js',
    },
  },
  plugins: {
    heal: {
      enabled: true,
    },
  },
  include: {},
  bootstrap: false,
  mocha: {},
  name: 'heal tests',
}
