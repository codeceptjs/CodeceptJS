export const config = {
  tests: './*_ftest.js',
  output: './output',
  helpers: {
    CustomHelper: {
      require: './customHelper.js',
    },
  },
  plugins: {
    junitReporter: {
      enabled: true,
      outputName: 'rerun-report.xml',
    },
    customReporter: {
      enabled: true,
      save: true,
    },
  },
  rerun: {
    minSuccess: 1,
    maxReruns: 3,
  },
  bootstrap: null,
  mocha: {},
  name: 'run-rerun',
};
