import { hopeThat, retryTo, tryTo, within } from 'codeceptjs/effects'

let attempts = 0

Feature('Browser requests')

Scenario('passing check in background', ({ I }) => {
  I.click('/api/save', { after: 100 })
  I.seeRequest('POST', '/api/save')
  I.seeResponse('POST', '/api/save', 200)
  I.dontSeeRequest('/api/other', 0.2)
  I.seeNextStep('after a passing check')
})

Scenario('long check does not hold the process', ({ I }) => {
  I.click('/api/save')
  I.seeRequest('/api/save', 60)
})

Scenario('failed test drops a long check', ({ I }) => {
  I.seeRequest('/api/missing', 60)
  I.waitForRequest('/api/absent', 0.1)
})

Scenario('failed check before the next step', ({ I }) => {
  I.click('/api/other')
  I.seeRequest('POST', '/api/settings')
  I.waitSeconds(0.5)
  I.seeNextStep('after a failed check')
})

Scenario('failed check at the end', ({ I }) => {
  I.click('/api/settings', { status: 500 })
  I.seeResponse('POST', '/api/settings', 200)
})

Scenario('unwanted request at the end', ({ I }) => {
  I.dontSeeRequest('/api/settings')
  I.click('/api/settings', { after: 100 })
})

Scenario('failed check inside tryTo', async ({ I }) => {
  await tryTo(() => {
    I.seeRequest('/api/settings', 0.05)
    I.waitSeconds(0.1)
    I.seeNextStep('inside tryTo')
  })
  I.seeNextStep('after tryTo')
})

Scenario('expected failure of a check', ({ I }) => {
  I.seeRequest('/api/settings')
}).throws(/expected request/)

Scenario('retried check', { retries: 1 }, ({ I }) => {
  I.click(attempts++ ? '/api/settings' : '/api/other')
  I.seeRequest('/api/settings')
})

Scenario('steps after await', async ({ I }) => {
  const startedAt = Date.now()
  I.click('/api/save', { after: 1000 })
  I.seeRequest('/api/save', 5)
  await I.seeNextStep('first')
  await new Promise(resolve => setTimeout(resolve, 50))
  within('form', () => I.seeNextStep('second'))
  await I.seeNextStep('third')
  if (Date.now() - startedAt > 500) throw new Error('steps were blocked by a check')
})

Scenario('checks inside effects', async ({ I }) => {
  await tryTo(() => I.seeRequest('/api/first', 0.1))
  I.click('/api/first')
  await hopeThat(() => I.seeRequest('/api/second', 0.1))
  I.click('/api/second')
  await retryTo(() => I.seeRequest('/api/third', 0.1), 2)
  I.click('/api/third')
  within('form', () => I.seeRequest('/api/fourth', 0.1))
  I.click('/api/fourth')
  I.seeNextStep('at the end')
})

for (const [name, effect] of Object.entries({ tryTo, hopeThat, retryTo: fn => retryTo(fn, 1), within: fn => within('form', fn) })) {
  Scenario(`failed check as the last step of ${name}`, async ({ I }) => {
    I.click('/api/save')
    await effect(() => I.seeRequest('/api/settings', 0.05))
  })
}

Scenario('check before failed tryTo', async ({ I }) => {
  I.seeRequest('/api/settings')
  await tryTo(() => within('form', () => I.waitForRequest('/api/absent', 0.01)))
})
