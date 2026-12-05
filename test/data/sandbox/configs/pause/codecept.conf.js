export const config = {
  tests: './*_test.js',
  output: './output',
  helpers: {
    PauseHelper: {
      require: './pauseHelper.js',
    },
  },
  plugins: {
    pause: {
      enabled: process.env.PAUSE_PLUGIN === 'true',
    },
  },
  name: 'pause',
}
