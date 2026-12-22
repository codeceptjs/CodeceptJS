import { createHash } from 'node:crypto'
import { Suite, Test } from 'mocha'
import { genTestId, serializeError, clearString, relativeDir } from '../utils.js'
import deserializeStep from '../step/deserialize.js'
import { enhanceMochaSuite } from './suite.js'
import { test as testWrapper } from './asyncWrapper.js'
/**
 * Factory function to create enhanced tests
 * @param {string} title - Test title
 * @param {Function} fn - Test function
 * @returns {CodeceptJS.Test & Mocha.Test} New enhanced test instance
 */
function createTest(title, fn) {
  const test = new Test(title, fn)
  return enhanceMochaTest(test)
}

/**
 * Enhances Mocha Test with CodeceptJS specific functionality using composition
 * @param {CodeceptJS.Test & Mocha.Test} test - Test instance to enhance
 * @returns {CodeceptJS.Test & Mocha.Test} Enhanced test instance
 */
function enhanceMochaTest(test) {
  // if no test, create a dummy one
  if (!test) test = createTest('...', () => {})
  // already enhanced
  if (test.codeceptjs) return test

  test.codeceptjs = true
  // Add properties
  test.tags = test.title.match(/(\@[a-zA-Z0-9-_]+)/g) || []
  test.steps = []
  test.config = { ...test.retriedTest?.()?.config }
  test.artifacts = []
  test.inject = {}
  test.opts = {}
  test.meta = {}

  test.notes = []
  test.addNote = (type, note) => {
    test.notes.push({ type, text: note })
  }

  // Add new methods
  /**
   * @param {Mocha.Suite} suite - The Mocha suite to add this test to
   */
  test.addToSuite = function (suite) {
    enhanceMochaSuite(suite)
    // Get testWrapper from asyncWrapper module
    suite.addTest(testWrapper(this))
    if (test.file && !suite.file) suite.file = test.file
    test.tags = [...(test.tags || []), ...(suite.tags || [])]
    test.fullTitle = () => `${suite.title}: ${test.title}`
    test.uid = genTestId(test)
  }

  test.applyOptions = function (opts) {
    if (!opts) opts = {}
    test.opts = opts
    test.meta = opts.meta || {}
    test.totalTimeout = opts.timeout
    if (opts.retries) this.retries(opts.retries)
  }

  test.simplify = function () {
    return serializeTest(this)
  }

  return test
}

function deserializeTest(test) {
  test = Object.assign(
    createTest(test.title || '', () => {}),
    test,
  )
  test.parent = Object.assign(new Suite(test.parent?.title || 'Suite'), test.parent)
  enhanceMochaSuite(test.parent)
  if (test.steps) test.steps = test.steps.map(deserializeStep)

  // Restore the custom fullTitle function to maintain consistency with original test
  if (test.parent) {
    test.fullTitle = () => `${test.parent.title}: ${test.title}`
  }

  return test
}

function serializeTest(test, error = null) {
  // test = { ...test }

  if (test.start && !test.duration) {
    const end = +new Date()
    test.duration = end - test.start
  }

  let err

  if (test.err) {
    err = serializeError(test.err)
    test.state = 'failed'
  } else if (error) {
    err = serializeError(error)
    test.state = 'failed'
  }
  const parent = {}
  if (test.parent) {
    parent.title = test.parent.title
    parent.file = test.parent.file
  }

  // Filtering for worker transport must not delete the live data table.
  const opts = { ...test.opts }
  for (const key of Object.keys(opts)) {
    if (typeof opts[key] === 'object' || typeof opts[key] === 'function') delete opts[key]
  }

  let steps = undefined
  if (Array.isArray(test.steps)) {
    steps = test.steps.map(step => (step.simplify ? step.simplify() : step))
  }

  return {
    opts,
    ...(test.example && { example: { ...test.example } }),
    tags: test.tags || [],
    uid: test.uid,
    retries: test._retries,
    title: test.title,
    state: test.state,
    notes: test.notes || [],
    meta: test.meta || {},
    artifacts: test.artifacts || {},
    duration: test.duration || 0,
    err,
    parent,
    steps,
  }
}

function cloneTest(test) {
  return deserializeTest(serializeTest(test))
}

/**
 * Get a filename from the test object
 * @param {CodeceptJS.Test} test
 * @param {Object}  options
 * @param {string}  options.suffix Add a suffix to the filename
 * @param {boolean} options.unique Add a unique suffix to the file
 *
 * @returns {string} the filename
 */
function testToFileName(test, { suffix = '', unique = false } = {}) {
  if (test.example && test.uid) {
    // Use the template, never the parameter values. Reserve space for the
    // identity before shortening the readable part, including for hooks.
    const hook = test.ctx?.test?.type === 'hook' ? test.ctx.test.title : ''
    const id = createHash('sha256').update(JSON.stringify([test.uid, hook, suffix])).digest('hex').slice(0, 16)
    const ending = `_${test.example.index}_${id}`
    const label = [test.example.name, hook, suffix].filter(Boolean).join('_').replace(/[^\p{L}\p{N}_-]+/gu, '_')
    let prefix = ''
    for (const character of label) {
      if (Buffer.byteLength(prefix + character) + ending.length > 100) break
      prefix += character
    }
    return prefix + ending
  }

  let fileName = test.title

  // remove tags with empty string (disable for now)
  // fileName = fileName.replace(/\@\w+/g, '')
  fileName = fileName.slice(0, 100)
  if (fileName.indexOf('{') !== -1) {
    fileName = fileName.substr(0, fileName.indexOf('{') - 3).trim()
  }

  // Apply unique suffix AFTER removing data part to ensure uniqueness
  if (unique) fileName = `${fileName}_${test?.uid || Math.floor(new Date().getTime())}`
  if (suffix) fileName = `${fileName}_${suffix}`
  if (test.ctx && test.ctx.test && test.ctx.test.type === 'hook') fileName = clearString(`${test.title}_${test.ctx.test.title}`)
  // TODO: add suite title to file name
  // if (test.parent && test.parent.title) {
  //   fileName = `${clearString(test.parent.title)}_${fileName}`
  // }
  fileName = clearString(fileName).slice(0, 100)

  return fileName
}

export { createTest, testToFileName, enhanceMochaTest, serializeTest, deserializeTest, cloneTest }

export default {
  createTest,
  testToFileName,
  enhanceMochaTest,
  serializeTest,
  deserializeTest,
  cloneTest,
}
