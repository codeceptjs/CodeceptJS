const works = kind => kind === 'sync' || kind === 'async'

export function scenarioPlan({ steps, healLimit }) {
  const trace = []
  let healed = 0
  for (const [i, { kind, fixes }] of steps.entries()) {
    trace.push(`step ${i}`)
    if (works(kind)) continue
    const tried = healed < healLimit ? fixes : []
    const fixed = tried.findIndex(works)
    tried.slice(0, fixed < 0 ? tried.length : fixed + 1).forEach((_, n) => trace.push(`fix ${i}.${n}`))
    if (fixed < 0) return { trace, healed, failed: i }
    healed++
  }
  return { trace, healed, failed: -1 }
}

export function scopePlan([name, ...rest], fix) {
  if (!name) return works(fix) ? { trace: ['step 0', 'fix 0.0', 'step 1'], failed: false } : { trace: ['step 0', 'fix 0.0'], failed: true }
  const inner = scopePlan(rest, fix)
  if (!inner.failed || name === 'within') return inner
  if (name === 'retryTo') return { trace: [...inner.trace, ...inner.trace], failed: true }
  return { trace: inner.trace, failed: false }
}

export function recipePlan(recipes, { step, error, test, path }) {
  return recipes
    .filter(r => !r.steps || r.steps.includes(step))
    .filter(r => !r.when || r.when === step)
    .filter(r => !r.error || error.includes(r.error))
    .filter(r => !r.grep || test.includes(r.grep))
    .filter(r => !r.url || r.url === path)
    .toSorted((a, b) => a.priority - b.priority)
    .map(r => r.name)
}
