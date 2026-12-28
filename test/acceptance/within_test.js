Feature('within', { retries: 3 })

Scenario('within with locate().at().find() should scope XPath @Playwright', async ({ I }) => {
  I.amOnPage('/form/bug5473')
  await within('#list2', async () => {
    await I.see('Second', locate('.item').at(1).find('.label'))
  })
})

Scenario('within on form @WebDriverIO @Puppeteer @Playwright', async ({ I }) => {
  I.amOnPage('/form/bug1467')
  I.see('TEST TEST')
  await within({ css: '[name=form2]' }, async () => {
    await I.checkOption('Yes')
    await I.seeCheckboxIsChecked({ css: 'input[name=first_test_radio]' })
  })
  I.seeCheckboxIsChecked({ css: 'form[name=form2] input[name=first_test_radio]' })
  I.dontSeeCheckboxIsChecked({ css: 'form[name=form1] input[name=first_test_radio]' })
})

Scenario('wait functions inside within @Playwright', async ({ I }) => {
  I.amOnPage('/form/wait_enabled')
  await within('body', async () => {
    I.waitForEnabled('#text', 2)
    I.waitForEnabled("//*[@name = 'test']", 2)
  })
  I.amOnPage('/info')
  await within('#grab-multiple', async () => {
    I.waitNumberOfVisibleElements('a', 3)
    I.waitNumberOfVisibleElements('//a', 3)
  })
})

Scenario('XPath waitForDetached and waitForText inside within @Playwright', async ({ I }) => {
  I.amOnPage('/form/wait_detached')
  await within('body', async () => {
    I.waitForDetached('//div[@id="step_2"]', 2)
  })
  I.amOnPage('/dynamic')
  await within('body', async () => {
    I.waitForText('Dynamic text', 2, '//div[@id="text"]')
  })
})

Scenario('switch iframe manually @WebDriverIO @Puppeteer @Playwright', ({ I }) => {
  I.amOnPage('/iframe')

  I.switchTo('iframe')
  I.fillField('rus', 'Updated')
  I.click('Sign in!')
  I.waitForText('Email Address')

  I.switchTo()
  I.see('Iframe test')
  I.dontSee('Email Address')
})

Scenario('within on iframe @WebDriverIO @Puppeteer @Playwright', async ({ I }) => {
  I.amOnPage('/iframe')
  await within({ frame: 'iframe' }, async () => {
    await I.fillField('rus', 'Updated')
    await I.click('Sign in!')
    await I.waitForText('Email Address')
  })
  I.see('Iframe test')
  I.dontSee('Email Address')
})

Scenario('within on iframe without iframe navigation @WebDriverIO @Puppeteer @Playwright', ({ I }) => {
  I.amOnPage('/iframe')
  within({ frame: 'iframe' }, async () => {
    await I.fillField('rus', 'Updated')
    await I.see('Sign in!')
  })
  I.see('Iframe test')
  I.dontSee('Sign in!')
})

Scenario('within on nested iframe without iframe navigation depth 2 @WebDriverIO @Puppeteer @Playwright', ({ I }) => {
  I.amOnPage('/iframe_nested')
  within({ frame: ['[name=wrapper]', '[name=content]'] }, () => {
    I.fillField('rus', 'Updated')
    I.see('Sign in!')
  })
  I.see('Nested Iframe test')
  I.dontSee('Sign in!')
})

Scenario('within on nested iframe depth 1 @WebDriverIO @Puppeteer @Playwright', ({ I }) => {
  I.amOnPage('/iframe')
  within({ frame: ['[name=content]'] }, () => {
    I.fillField('rus', 'Updated')
    I.click('Sign in!')
    I.waitForText('Email Address')
  })
  I.see('Iframe test')
  I.dontSee('Email Address')
})

Scenario('within on nested iframe depth 2 @WebDriverIO @Puppeteer @Playwright', ({ I }) => {
  I.amOnPage('/iframe_nested')
  within({ frame: ['[name=wrapper]', '[name=content]'] }, () => {
    I.fillField('rus', 'Updated')
    I.click('Sign in!')
    I.see('Email Address')
  })
  I.see('Nested Iframe test')
  I.dontSee('Email Address')
})

Scenario('within on nested iframe depth 2 and mixed id and xpath selector @WebDriverIO @Puppeteer @Playwright', ({ I }) => {
  I.amOnPage('/iframe_nested')
  within({ frame: ['#wrapperId', '[name=content]'] }, () => {
    I.fillField('rus', 'Updated')
    I.click('Sign in!')
    I.see('Email Address')
  })
  I.see('Nested Iframe test')
  I.dontSee('Email Address')
})

Scenario('within on nested iframe depth 2 and mixed class and xpath selector @WebDriverIO @Puppeteer @Playwright', ({ I }) => {
  I.amOnPage('/iframe_nested')
  within({ frame: ['.wrapperClass', '[name=content]'] }, () => {
    I.fillField('rus', 'Updated')
    I.click('Sign in!')
    I.see('Email Address')
  })
  I.see('Nested Iframe test')
  I.dontSee('Email Address')
})

Scenario('should throw exception if element not found @WebDriverIO @Puppeteer @Playwright @Obscura @Lightpanda @Moli @BloodBrowser @Kitesurf', async ({ I }) => {
  I.amOnPage('/form/textarea')
  await within('#grab-multiple', async () => {
    return await I.grabTextFrom('#first-link')
  })
}).throws(/found/)

Scenario('should return a value @WebDriverIO @Puppeteer @Playwright', async ({ I }) => {
  // Ensure browser is initialized by forcing a simple operation first
  I.amOnPage('/info')
  await I.waitForElement('#grab-multiple', 5)
  const val = await within('#grab-multiple', async () => {
    return await I.grabTextFrom('#first-link')
  })
  I.fillField('rus', val)
  I.pressKey('Enter')
  I.see('[rus] => First')
}).retry(0)
