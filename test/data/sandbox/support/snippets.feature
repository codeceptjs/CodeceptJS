Feature: Snippets

  Background:
    Given I am signed in as a customer

  Scenario: keywords and quotes
    Given I have a coupon
    When I open the cart
    Then I see the total
    But I don't see "John's" discount
    * I see 2 coupons in the cart
