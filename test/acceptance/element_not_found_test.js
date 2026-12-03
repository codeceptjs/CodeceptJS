import { expect } from 'chai'

import { tryTo } from '../../lib/effects.js'

Feature('ElementNotFound hints')

Scenario('missing element does not cause page errors with cross-origin iframes @Playwright', async ({ I }) => {
  const errors = []
  const onPageError = err => errors.push(err.message)

  I.amOnPage('/')
  await I.executeScript(async () => {
    const addFrame = attrs => {
      const frame = document.createElement('iframe')
      Object.assign(frame, attrs)
      const loaded = new Promise(resolve => frame.addEventListener('load', resolve))
      document.body.append(frame)
      return loaded
    }
    await addFrame({ src: 'data:text/html,<p>cross-origin</p>' })
    await addFrame({ src: '/info', sandbox: '' })
  })
  await I.usePlaywrightTo('listen to page errors', async ({ page }) => page.on('pageerror', onPageError))

  const clicked = await tryTo(() => I.click('//button[@id="missing"]'))

  await I.usePlaywrightTo('stop listening to page errors', async ({ page }) => {
    await page.waitForTimeout(500)
    page.off('pageerror', onPageError)
  })
  expect(clicked).to.equal(false)
  expect(errors).to.deep.equal([])
})
