import { resolve } from 'path'
import { genTestId } from '../utils.js'

export function distinguishExamples(tests) {
  const reserved = new Set()
  const next = new Map()
  const ids = new Set()
  for (const test of tests) {
    const title = test.fullTitle().trimEnd()
    reserved.add(title)
    if (!test.example) {
      next.set(title, 2)
      ids.add(test.uid)
    }
  }

  for (const test of tests) {
    if (!test.example) continue
    const title = test.fullTitle().trimEnd()
    let n = next.get(title) ?? 2
    if (next.has(title) || ids.has(test.uid)) {
      const base = test.title.trimEnd()
      do {
        test.title = `${base} [example ${n++}]`
        test.uid = genTestId(test)
      } while (reserved.has(test.fullTitle()) || ids.has(test.uid))
    }
    next.set(title, n)
    ids.add(test.uid)
  }
  return tests
}

export function alignExampleUids(tests, recorded) {
  const scenarios = new Map()
  for (const test of tests) {
    if (!test.example) continue
    const key = JSON.stringify([resolve(test.file), test.parent.title, test.example.name])
    if (!scenarios.has(key)) scenarios.set(key, [])
    scenarios.get(key).push(test)
  }

  for (const [key, rows] of scenarios) {
    if (!recorded.has(key)) {
      recorded.set(key, new Set(rows.map(row => row.uid)))
      continue
    }
    // Rows are matched by content first, because their order can differ between loads
    const unclaimed = new Set(recorded.get(key))
    const changed = rows.filter(row => !unclaimed.delete(row.uid))
    const uids = [...unclaimed]
    changed.slice(0, uids.length).forEach((row, i) => {
      row.uid = uids[i]
    })
  }
}
