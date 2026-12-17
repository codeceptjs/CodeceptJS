const port = process.env.VCR_PORT || 8131

export const config = {
  tests: './*_test.js',
  output: './output',
  timeout: 20,
  helpers: {
    Playwright: {
      url: `http://127.0.0.1:${port}`,
      show: false,
      browser: 'chromium',
      channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    },
  },
  webServer: {
    command: 'node server.js',
    url: `http://127.0.0.1:${port}`,
    timeout: 10000,
  },
  plugins: {
    vcr: {
      enabled: true,
      match: '**/api/**',
    },
  },
  name: 'vcr',
}
