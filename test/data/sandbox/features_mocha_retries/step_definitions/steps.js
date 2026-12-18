import { Given, Then } from '../../../../../lib/mocha/bdd.js'

const attempts = {}
let backgroundRuns = 0

Given('the background counts a run', () => {
  backgroundRuns++
})

Then('{string} fails until attempt {int}', (name, passingAttempt) => {
  attempts[name] = (attempts[name] || 0) + 1
  console.log(`[${name}] attempt ${attempts[name]}, background run ${backgroundRuns}`)
  if (attempts[name] < passingAttempt) throw new Error(`${name} failed on attempt ${attempts[name]}`)
})
