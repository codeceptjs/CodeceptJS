export const config = {
  tests: './workers-killed/*.js',
  timeout: 300000,
  output: './output',
  helpers: {
    FileSystem: {},
  },
  include: {},
  mocha: {},
  name: 'sandbox',
}
