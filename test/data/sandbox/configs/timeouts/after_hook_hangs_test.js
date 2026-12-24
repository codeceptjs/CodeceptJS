Feature('Timeout of After hook')

After(({ I }) => {
  I.waitForSleep(5000)
})

Scenario('has a hanging hook', { timeout: 0.5 }, ({ I }) => {
  I.waitForSleep(10)
})
