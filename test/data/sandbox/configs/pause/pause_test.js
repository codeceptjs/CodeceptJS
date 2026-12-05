Feature('Pause')

Scenario('pause in the middle @pause', ({ I }) => {
  I.doStep('before')
  pause({ user: 'bob' })
  I.doStep('after')
})

Scenario('slow step after pause @slow', ({ I }) => {
  pause()
  I.waitMs(3000)
})

Scenario('failing test @fail', ({ I }) => {
  I.doStep('before')
  I.failStep()
})

Scenario('passing test @fail', ({ I }) => {
  I.doStep('second')
})
