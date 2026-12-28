@Playwright @Puppeteer @WebDriverIO @bdd @hookCapture @Obscura @Moli @BloodBrowser
Feature: Before hooks receive the real scenario

  Background:
    Given I opened website

  @scenarioHook
  Scenario: Before hook captures scenario metadata
    Then the Before hook should have captured this scenario
