let attempt = 0

Feature('Mocha retries in classic tests')

Scenario('classic scenario recovers on the third attempt', () => {
  attempt++
  console.log(`[classic] attempt ${attempt}`)
  if (attempt < 3) throw new Error(`classic failed on attempt ${attempt}`)
})
