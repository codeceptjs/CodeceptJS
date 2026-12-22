import { genTestId } from '../utils.js'

const renamed = new WeakMap()

// Resolve collisions in declaration order, before grep and worker sharding.
// This runs for standalone registrations and again across loaded files. Keep
// ordinary tests and previously unique examples (including their UIDs) intact.
export function distinguishExamples(tests) {
  const reserved = new Set()
  const used = new Set()
  // Chained .tag() can change the display title after UID generation.
  const ids = new Set()
  for (const test of tests) {
    // Recalculate local suffixes when several registrations are combined.
    const local = renamed.get(test)
    if (local && local.assigned === test.title) {
      test.title = local.title
      test.uid = local.uid
      renamed.delete(test)
    }
    reserved.add(test.fullTitle().trimEnd())
    if (!test.example) {
      used.add(test.fullTitle().trimEnd())
      ids.add(test.uid)
    }
  }

  const next = new Map()
  for (const test of tests) {
    if (!test.example) continue
    const title = test.fullTitle().trimEnd()
    if (used.has(title) || ids.has(test.uid)) {
      const original = { title: test.title, uid: test.uid }
      const base = test.title.trimEnd()
      let n = next.get(title) ?? 2
      do {
        test.title = `${base} [example ${n++}]`
      } while (reserved.has(test.fullTitle().trimEnd()) || used.has(test.fullTitle().trimEnd()))
      next.set(title, n)
      renamed.set(test, { ...original, assigned: test.title })
      test.uid = genTestId(test)
    }
    used.add(test.fullTitle().trimEnd())
    ids.add(test.uid)
  }
}
