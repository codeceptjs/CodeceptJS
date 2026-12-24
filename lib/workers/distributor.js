import Container from '../container.js'
import MochaFactory from '../mocha/factory.js'
import loadTests from '../mocha/loadTests.js'

export const exampleUids = new Map()

/**
 * Allocates `count` empty bucket arrays.
 * @param {number} count
 * @returns {string[][]}
 */
export function createEmptyGroups(count) {
  return Array.from({ length: Math.max(0, count) }, () => [])
}

/**
 * Returns the index of the group with the fewest assigned tests.
 * @param {Array<Array<unknown>>} groups
 * @returns {number}
 */
export function indexOfSmallestGroup(groups) {
  let minIndex = 0
  for (let i = 1; i < groups.length; i++) {
    if (groups[i].length < groups[minIndex].length) {
      minIndex = i
    }
  }
  return minIndex
}

/**
 * Checks whether a Mocha test matches the active grep / invert options.
 */
export function matchesGrep(mocha, test) {
  const { grep, invert } = mocha.options
  if (!grep) return true
  return grep.test(test.fullTitle()) !== Boolean(invert)
}

/**
 * Removes empty groups while keeping at least one group when all are empty.
 */
export function withoutEmptyGroups(groups) {
  const nonEmpty = groups.filter(group => group.length > 0)
  return nonEmpty.length ? nonEmpty : groups.slice(0, 1)
}

/**
 * Loads test files into a fresh Mocha instance, runs `callback(mocha)`, and always unloads files.
 */
export async function withLoadedMocha(files, mochaConfig, options, callback, { codecept = null, reload = false } = {}) {
  Container.createMocha(mochaConfig || {}, options)
  const mocha = Container.mocha()
  mocha.files = files
  try {
    await loadTests(mocha, { reload, exampleUids })
    if (codecept) {
      codecept.filterLastFailedTests(mocha)
    }
    return await callback(mocha)
  } finally {
    mocha.unloadFiles()
  }
}

/**
 * Distributes test UIDs round-robin across `workerCount` groups.
 */
export function distributeTestsRoundRobin(mocha, workerCount, excludeUids = null) {
  const groups = createEmptyGroups(workerCount)
  if (!groups.length) return groups

  const allTests = []
  mocha.suite.eachTest(test => {
    if (test) allTests.push(test)
  })

  const matched = allTests.filter(test => matchesGrep(mocha, test))
  let candidates = matched.length ? matched : allTests

  if (excludeUids?.size) {
    candidates = candidates.filter(test => !excludeUids.has(test.uid))
  }

  for (let i = 0; i < candidates.length; i++) {
    groups[i % groups.length].push(candidates[i].uid)
  }

  return groups
}

/**
 * Distributes suite test UIDs greedily into the currently smallest worker group.
 */
export function distributeSuitesGreedy(mocha, workerCount, excludeUids = null) {
  const groups = createEmptyGroups(workerCount)
  if (!groups.length) return groups

  const allSuites = mocha.suite.suites.map(suite => suite.tests.filter(Boolean))
  const matchedSuites = allSuites.map(tests => tests.filter(test => matchesGrep(mocha, test))).filter(tests => tests.length > 0)

  let candidateSuites = matchedSuites.length ? matchedSuites : allSuites

  if (excludeUids?.size) {
    candidateSuites = candidateSuites.map(tests => tests.filter(test => !excludeUids.has(test.uid))).filter(tests => tests.length > 0)
  }

  for (const tests of candidateSuites) {
    const targetIndex = indexOfSmallestGroup(groups)
    for (const test of tests) {
      groups[targetIndex].push(test.uid)
    }
  }

  return groups
}

/**
 * Collects UIDs of tests matching both the serial regex pattern and Mocha grep filters.
 */
export function collectSerialTestUids(mocha, pattern) {
  if (!pattern) return []
  const serialRegex = new RegExp(pattern)
  const serialUids = []

  mocha.suite.eachTest(test => {
    if (test && serialRegex.test(test.fullTitle()) && matchesGrep(mocha, test)) {
      serialUids.push(test.uid)
    }
  })

  return serialUids
}

/**
 * Removes serial test UIDs from pre-built test groups and drops groups that become empty.
 */
export function excludeSerialTestsFromGroups(groups, serialUids) {
  if (!serialUids?.length) return groups
  const serialSet = new Set(serialUids)
  return groups.map(group => group.filter(uid => !serialSet.has(uid))).filter(group => group.length > 0)
}

/**
 * Loads Mocha once and computes both parallel test groups and serial test UIDs together,
 * avoiding a duplicate file import pass and keeping parallel buckets balanced.
 */
export async function distributeTestsWithSerial({ files, mochaConfig, options, codecept, by, workerCount, serialPattern }) {
  return withLoadedMocha(
    files,
    mochaConfig,
    options,
    mocha => {
      const serialTests = collectSerialTestUids(mocha, serialPattern)
      const serialSet = serialTests.length ? new Set(serialTests) : null

      const rawGroups = by === 'suite' ? distributeSuitesGreedy(mocha, workerCount, serialSet) : distributeTestsRoundRobin(mocha, workerCount, serialSet)

      // When serial tests claimed every matching test, leave testGroups empty so only the serial worker runs.
      // Otherwise preserve at least one group when grep matched nothing so emptyRun can report suggestions.
      const testGroups = serialSet ? rawGroups.filter(group => group.length > 0) : withoutEmptyGroups(rawGroups)

      return { testGroups, serialTests }
    },
    { codecept },
  )
}

/**
 * Loads an array of test files into an isolated Mocha instance and extracts their test UIDs.
 */
export async function convertFilesToTestUids(testFiles) {
  if (!Array.isArray(testFiles)) return []

  const mocha = MochaFactory.create({}, {})
  mocha.files = testFiles
  try {
    await loadTests(mocha, { exampleUids })
    const uids = []
    mocha.suite.eachTest(test => {
      if (test) uids.push(test.uid)
    })
    return uids
  } finally {
    mocha.unloadFiles()
  }
}
