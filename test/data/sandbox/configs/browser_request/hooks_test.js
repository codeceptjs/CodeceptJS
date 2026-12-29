Feature('check in After')

After(({ I }) => {
  I.seeRequest('/api/after')
})

Scenario('passes before After', ({ I }) => {
  I.seeNextStep('in a scenario')
})

Feature('check in BeforeSuite')

BeforeSuite(({ I }) => {
  I.seeRequest('/api/before-suite')
})

Scenario('is not executed after BeforeSuite', ({ I }) => {
  I.seeNextStep('in a scenario')
})

Feature('check in AfterSuite')

AfterSuite(({ I }) => {
  I.seeRequest('/api/after-suite')
})

Scenario('passes before AfterSuite', ({ I }) => {
  I.seeNextStep('in a scenario')
})
