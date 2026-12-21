Property('exactly one tab is selected per tab list').check(({ I }) => {
  I.dontSeeElement({ xpath: '//*[@role="tablist"][count(.//*[@role="tab"][@aria-selected="true"]) != 1]' })
})
