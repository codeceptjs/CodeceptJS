Feature('Heal')

Scenario('sync steps after a heal', ({ I }) => {
  I.click('Place order')
  I.see('sync order placed')
})

Scenario('async steps after a heal', async ({ I }) => {
  await I.click('Place order')
  await I.see('async order placed')
})
