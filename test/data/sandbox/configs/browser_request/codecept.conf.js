export const config = {
  tests: './*_test.js',
  output: './output',
  helpers: {
    FakeBrowser: {
      require: './fakeBrowser_helper.js',
    },
    BrowserRequest: {
      timeout: 0.3,
    },
  },
  name: 'browser_request',
}
