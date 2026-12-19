# WebElement API

The WebElement class provides a unified interface for interacting with elements across different CodeceptJS helpers (Playwright, WebDriver, Puppeteer). It wraps native element instances and provides consistent methods regardless of the underlying helper.

## Basic Usage

```javascript
// Get WebElement instances from any helper
const element = await I.grabWebElement('#button')
const elements = await I.grabWebElements('.items')

// Use consistent API across all helpers
const text = await element.getText()
const isVisible = await element.isVisible()
await element.click()
await element.type('Hello World')

// Find child elements
const childElement = await element.$('.child-selector')
const childElements = await element.$$('.child-items')
```

## API Methods

### Element Properties

#### `getText()`

Get the text content of the element.

```javascript
const text = await element.getText()
console.log(text) // "Button Text"
```

#### `getAttribute(name)`

Get the value of a specific attribute.

```javascript
const id = await element.getAttribute('id')
const className = await element.getAttribute('class')
```

#### `getProperty(name)`

Get the value of a JavaScript property.

```javascript
const value = await element.getProperty('value')
const checked = await element.getProperty('checked')
```

#### `getInnerHTML()`

Get the inner HTML content of the element.

```javascript
const html = await element.getInnerHTML()
console.log(html) // "<span>Content</span>"
```

#### `getValue()`

Get the value of input elements.

```javascript
const inputValue = await element.getValue()
```

### Element State

#### `isVisible()`

Check if the element is visible.

```javascript
const visible = await element.isVisible()
if (visible) {
  console.log('Element is visible')
}
```

#### `isEnabled()`

Check if the element is enabled (not disabled).

```javascript
const enabled = await element.isEnabled()
if (enabled) {
  await element.click()
}
```

#### `exists()`

Check if the element exists in the DOM.

```javascript
const exists = await element.exists()
if (exists) {
  console.log('Element exists')
}
```

#### `getBoundingBox()`

Get the element's bounding box (position and size).

```javascript
const box = await element.getBoundingBox()
console.log(box) // { x: 100, y: 200, width: 150, height: 50 }
```

### Element Interactions

#### `click(options)`

Click the element.

```javascript
await element.click()
// With options (Playwright/Puppeteer)
await element.click({ button: 'right' })
```

#### `type(text, options)`

Type text into the element.

```javascript
await element.type('Hello World')
// With options (Playwright/Puppeteer)
await element.type('Hello', { delay: 100 })
```

### Child Element Search

#### `$(locator)`

Find the first child element matching the locator.

```javascript
const childElement = await element.$('.child-class')
if (childElement) {
  await childElement.click()
}
```

#### `$$(locator)`

Find all child elements matching the locator.

```javascript
const childElements = await element.$$('.child-items')
for (const child of childElements) {
  const text = await child.getText()
  console.log(text)
}
```

### Native Access

#### `getNativeElement()`

Get the original native element instance.

```javascript
const nativeElement = element.getNativeElement()
// For Playwright: ElementHandle
// For WebDriver: WebElement
// For Puppeteer: ElementHandle
```

#### `getHelper()`

Get the helper instance that created this WebElement.

```javascript
const helper = element.getHelper()
console.log(helper.constructor.name) // "Playwright", "WebDriver", or "Puppeteer"
```

## Preloaded Data

`preload()` reads the element's data in a single browser call and stores it as plain properties, so it can be read synchronously, logged or serialized:

```javascript
const element = await I.grabWebElement('button.primary')
await element.preload()

element.html        // '<button type="submit" class="btn primary">Save</button>'
element.text        // 'Save'
element.attrs.type  // 'submit'
await element.getText() // live call, reads the element again
```

| Property | Description |
| --- | --- |
| `preloaded` | `true` after a successful `preload()` |
| `tag` | lowercase tag name |
| `role` | `role` attribute or the implicit role of common elements (`button`, `link`, `textbox`, `checkbox`, `combobox`, `heading`, …) |
| `name` | accessible name: `aria-label`, `aria-labelledby`, associated `<label>`, `alt`, `title`, `placeholder`, then text |
| `text` | visible text, whitespace-normalized, up to 200 characters |
| `html` | outer HTML with children collapsed to text, up to 300 characters |
| `attrs` | `id`, `class`, `name`, `type`, `href`, `value`, `aria-*`, `data-testid`, `placeholder`, `disabled`, `checked` |
| `visible`, `enabled` | state at preload time |

The properties are `undefined` until `preload()` ran and describe the element at preload time. `preload()` never throws: when the element is detached nothing is stored and `preloaded` stays `false`. The `value` of password inputs is always `*****`.

- `describe()` returns the preloaded data as a plain object, preloading first when needed.
- `toJSON()` returns the preloaded data, so `JSON.stringify(element)` gives a usable snapshot.

### `release()`

Drops the native element handle. Preloaded properties keep working; live methods (`getText()`, `click()`, …) throw `Element was released after its step finished`.

## Step Target Element

Every helper step that acts on an element records it as `step.element`: a `WebElement` of the element the step clicked, filled, checked or selected. `step.elements` holds all of them in order (`dragAndDrop` records source and target).

```javascript
import { event, store } from 'codeceptjs'

store.saveStepTargetElement = true

event.dispatcher.on(event.step.finished, step => {
  if (step.element?.text.includes('Save')) {
    console.log(step.element.html)
  }
})
```

- `step.element` is `null` for steps that don't act on an element (`amOnPage`, `pressKey`) and for `see*`, `dontSee*`, `grab*` and `wait*` steps.
- With `store.saveStepTargetElement` enabled (automatically with `--debug` and `--verbose`), the element is preloaded right before the action, so its properties describe what the user saw even if the action removed or changed the element. When the flag is off, nothing is read from the browser.
- On `step.finished` the element is released: preloaded data stays, the native handle is dropped. Listeners of `event.step.after` and recorder tasks they queue still get the live element.
- A preloaded `step.element` is passed from [workers](/parallel) to the main process and to reporters as a released `WebElement` with the same properties.

Supported by Playwright, Puppeteer, WebDriver and CDPBrowser-based helpers. Appium steps keep `step.element = null`.

## Locator Support

The `$()` and `$$()` methods support various locator formats:

```javascript
// CSS selectors
await element.$('.class-name')
await element.$('#element-id')

// CodeceptJS locator objects
await element.$({ css: '.my-class' })
await element.$({ xpath: '//div[@class="test"]' })
await element.$({ id: 'element-id' })
await element.$({ name: 'field-name' })
await element.$({ className: 'my-class' })
```

## Cross-Helper Compatibility

The same WebElement code works across all supported helpers:

```javascript
// This code works identically with Playwright, WebDriver, and Puppeteer
const loginForm = await I.grabWebElement('#login-form')
const usernameField = await loginForm.$('[name="username"]')
const passwordField = await loginForm.$('[name="password"]')
const submitButton = await loginForm.$('button[type="submit"]')

await usernameField.type('user@example.com')
await passwordField.type('password123')
await submitButton.click()
```

## Migration from Native Elements

If you were previously using native elements, you can gradually migrate:

```javascript
// Old way - helper-specific
const nativeElements = await I.grabWebElements('.items')
// Different API for each helper

// New way - unified
const webElements = await I.grabWebElements('.items')
// Same API across all helpers

// Backward compatibility
const nativeElement = webElements[0].getNativeElement()
// Use native methods if needed
```

## Error Handling

WebElement methods will throw appropriate errors when operations fail:

```javascript
try {
  const element = await I.grabWebElement('#nonexistent')
} catch (error) {
  console.log('Element not found')
}

try {
  await element.click()
} catch (error) {
  console.log('Click failed:', error.message)
}
```
