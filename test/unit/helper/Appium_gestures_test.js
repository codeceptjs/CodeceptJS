import { expect } from 'chai'
import sinon from 'sinon'
import Appium from '../../../lib/helper/Appium.js'

function createApp(platform = 'Android') {
  const app = new Appium({
    platform,
    desiredCapabilities: {
      platformName: platform,
    },
  })
  const element = { longPress: sinon.stub().resolves(), pinch: sinon.stub().resolves(), zoom: sinon.stub().resolves() }
  app.browser = { $: sinon.stub().resolves(element), deepLink: sinon.stub().resolves() }
  return { app, element }
}

describe('Appium gestures', () => {
  for (const gesture of ['longPress', 'pinch', 'zoom']) {
    it(`should perform ${gesture} on the located element`, async () => {
      const { app, element } = createApp()
      await app[gesture]('~map', { duration: 2000 })
      expect(app.browser.$.calledOnceWith('~map')).to.be.true
      expect(element[gesture].calledOnceWith({ duration: 2000 })).to.be.true
    })

    it(`should pick the platform locator for ${gesture}`, async () => {
      const { app } = createApp('iOS')
      await app[gesture]({ android: '~android-map', ios: '~ios-map' })
      expect(app.browser.$.calledOnceWith('~ios-map')).to.be.true
    })
  }

  it('should open a deep link in the given app', async () => {
    const { app } = createApp()
    await app.openDeepLink('myapp://profile/42', 'com.example.myapp')
    expect(app.browser.deepLink.calledOnceWith('myapp://profile/42', 'com.example.myapp')).to.be.true
  })
})
