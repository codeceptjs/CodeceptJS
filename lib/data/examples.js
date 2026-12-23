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
