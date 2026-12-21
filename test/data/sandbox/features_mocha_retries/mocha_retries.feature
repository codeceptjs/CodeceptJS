Feature: Mocha retries in BDD

  Background:
    Given the background counts a run

  Scenario: recovers on the third attempt
    Then "single scenario" fails until attempt 3

  Scenario Outline: outline recovers on the second attempt
    Then "<name>" fails until attempt 2

    Examples:
      | name      |
      | outline A |
      | outline B |

  Scenario: never recovers
    Then "always failing" fails until attempt 99
