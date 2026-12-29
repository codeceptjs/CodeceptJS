export const config = {
  tests: './*_test.js',
  timeout: 10000,
  output: './output',
  helpers: {
    Playwright: {
      url: 'http://localhost',
      browser: 'chromium',
    },
    BrowserRequest: {},
  },
  include: {},
  bootstrap: false,
  mocha: {},
  name: 'sandbox',
};
