Feature('Timeout with After hook')

After(({ I }) => {
  I.waitForSleep(300)
})

Scenario('exceeds its timeout', { timeout: 0.5 }, ({ I }) => {
  I.waitForSleep(2000)
})

Scenario('uses most of its timeout', { timeout: 1 }, ({ I }) => {
  I.waitForSleep(800)
})

Scenario('runs after a timed out test', ({ I }) => {
  I.waitForSleep(10)
})
