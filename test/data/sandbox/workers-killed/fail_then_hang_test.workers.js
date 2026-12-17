Feature('Killed Worker')

Scenario('fails before worker is killed', () => {
  throw new Error('failure inside soon-dead worker')
})

Scenario('hangs until the watchdog kills the worker', async () => {
  await new Promise(resolve => setTimeout(resolve, 120000))
})
