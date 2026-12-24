import { randomUUID } from 'crypto'
import fs from 'fs'
import os from 'os'
import path from 'path'
import Container from '../container.js'
import Locator from '../locator.js'
import { buildLocatorString } from '../helper/Playwright.js'
import { findByPlaywrightLocator } from '../helper/extras/PlaywrightLocator.js'
import { compareData, comparePngBuffers } from './comparator.js'

const POLL_INTERVALS_MS = [0, 100, 250, 500]
const SNAPSHOT_STYLE_ATTR = 'data-codecept-snapshot-style'
const SNAPSHOT_MASK_ATTR = 'data-codecept-snapshot-mask'

const DISABLE_ANIMATIONS_CSS = `
*, *::before, *::after {
  animation-duration: 0s !important;
  animation-delay: 0s !important;
  transition-duration: 0s !important;
  transition-delay: 0s !important;
  scroll-behavior: auto !important;
}
`

const HIDE_CARET_CSS = `
*, *::before, *::after {
  caret-color: transparent !important;
}
`

/**
 * Picks the acting browser/mobile helper to capture visual snapshots with.
 * Honors explicit `preferredHelperName`, otherwise checks standard acting helpers and any custom helper with `saveScreenshot`.
 */
export function resolveActingHelper(helpers = Container.helpers(), preferredHelperName) {
  if (!helpers || typeof helpers !== 'object') return null

  if (preferredHelperName) {
    return helpers[preferredHelperName] || null
  }

  for (const name of Container.STANDARD_ACTING_HELPERS) {
    if (helpers[name]) return helpers[name]
  }

  for (const [name, helper] of Object.entries(helpers)) {
    if (name === 'Snapshots') continue
    if (typeof helper?.saveScreenshot === 'function') return helper
  }

  return null
}

export function isPlaywrightHelper(helper) {
  if (!helper || !helper.page) return false
  return helper.constructor?.name === 'Playwright' || typeof helper.page._expectScreenshot === 'function'
}

export function inferProjectName(helper, snapshotConfig = {}) {
  if (snapshotConfig.projectName) return snapshotConfig.projectName
  if (!helper) return 'default'
  return helper.options?.browser || helper.options?.product || helper.constructor?.name?.toLowerCase() || 'default'
}

async function resolvePlaywrightMaskLocator(helper, locator) {
  if (!locator) return undefined
  if (typeof locator.selectorForQuery === 'function' || locator._apiName === 'Locator') {
    return locator
  }

  const context = await helper._getContext()
  const isPwLocator = locator.type === 'pw' || (locator.locator && locator.locator.pw) || locator.pw
  if (isPwLocator) {
    return findByPlaywrightLocator.call(helper, context, locator)
  }

  const loc = new Locator(locator, 'css')
  if (loc.isRole()) {
    const roleObj = loc.locator || {}
    const roleOpts = {}
    if (roleObj.text) roleOpts.name = roleObj.text
    if (roleObj.name) roleOpts.name = roleObj.name
    if (roleObj.exact !== undefined) roleOpts.exact = roleObj.exact
    return context.getByRole(roleObj.role, Object.keys(roleOpts).length > 0 ? roleOpts : undefined)
  }

  return context.locator(buildLocatorString(loc))
}

async function resolvePlaywrightTargetLocator(helper, locator) {
  if (!locator) return undefined
  if (typeof locator.selectorForQuery === 'function' || locator._apiName === 'Locator') {
    return locator
  }
  return helper._locateElement(locator)
}

/**
 * Playwright native visual backend: delegates directly to Playwright's browser-server
 * `page._expectScreenshot(...)` RPC for stability waiting, animation disabling, masking,
 * CSS style injection, PNG/WebP encoding, and pixelmatch/ssim-cie94 comparison.
 */
export async function captureAndComparePlaywright({ helper, locator, expected, options, style, timeout, screenshotType, mimeType }) {
  const { page } = helper
  if (!page || (typeof page.isClosed === 'function' && page.isClosed())) {
    throw new Error('Cannot take visual snapshot: Playwright page is not open')
  }

  const pwLocator = locator ? await resolvePlaywrightTargetLocator(helper, locator) : undefined
  const rawMasks = options.mask ? (Array.isArray(options.mask) ? options.mask : [options.mask]) : undefined
  const resolvedMasks = rawMasks ? await Promise.all(rawMasks.map(item => resolvePlaywrightMaskLocator(helper, item))) : undefined

  const expectScreenshotOptions = {
    locator: pwLocator,
    animations: options.animations ?? 'disabled',
    caret: options.caret ?? 'hide',
    clip: options.clip,
    fullPage: options.fullPage,
    mask: resolvedMasks,
    maskColor: options.maskColor,
    omitBackground: options.omitBackground,
    scale: options.scale ?? 'css',
    style,
    isNot: false,
    timeout,
    type: screenshotType,
    comparator: options.comparator,
    maxDiffPixels: options.maxDiffPixels,
    maxDiffPixelRatio: options.maxDiffPixelRatio,
    threshold: options.threshold,
    expected,
  }

  const hasScreencastOverlays = typeof page.screencast?.hideOverlays === 'function' && typeof page.screencast?.showOverlays === 'function'
  if (hasScreencastOverlays) {
    await page.screencast.hideOverlays()
  }

  try {
    if (typeof page._expectScreenshot === 'function') {
      return await page._expectScreenshot(expectScreenshotOptions)
    }

    // Fallback if a future Playwright version removes `_expectScreenshot`
    const shotOpts = {
      animations: expectScreenshotOptions.animations,
      caret: expectScreenshotOptions.caret,
      clip: expectScreenshotOptions.clip,
      fullPage: expectScreenshotOptions.fullPage,
      mask: expectScreenshotOptions.mask,
      maskColor: expectScreenshotOptions.maskColor,
      omitBackground: expectScreenshotOptions.omitBackground,
      scale: expectScreenshotOptions.scale,
      style: expectScreenshotOptions.style,
      timeout: expectScreenshotOptions.timeout,
      type: expectScreenshotOptions.type,
    }
    const actual = pwLocator ? await pwLocator.screenshot(shotOpts) : await page.screenshot(shotOpts)
    if (!expected) return { actual }

    const mismatch = await compareData(actual, expected, mimeType, expectScreenshotOptions, { preferPlaywright: true })
    if (!mismatch) return {}
    return { actual, diff: mismatch.diff, errorMessage: mismatch.errorMessage }
  } finally {
    if (hasScreencastOverlays) {
      await page.screencast.showOverlays()
    }
  }
}

// --- Generic multi-helper backend (Puppeteer, WebDriver, Appium, CDPBrowser/Obscura/Lightpanda/Moli/Kitesurf, custom helpers) ---

function extractMaskCssSelectors(mask) {
  if (!mask) return []
  const list = Array.isArray(mask) ? mask : [mask]
  const selectors = []
  for (const item of list) {
    if (typeof item === 'string') {
      selectors.push(item)
    } else if (item && typeof item === 'object') {
      if (item.css) selectors.push(item.css)
      else if (item.id) selectors.push(`#${item.id}`)
      else if (item.name) selectors.push(`[name="${item.name}"]`)
      else if (typeof item.toCss === 'function') selectors.push(item.toCss())
    }
  }
  return selectors
}

function buildInjectedCss({ animations, caret, style }) {
  const parts = []
  if ((animations ?? 'disabled') === 'disabled') parts.push(DISABLE_ANIMATIONS_CSS)
  if ((caret ?? 'hide') === 'hide') parts.push(HIDE_CARET_CSS)
  if (style) parts.push(style)
  return parts.join('\n').trim()
}

async function evalInGenericHelper(helper, fn, arg) {
  try {
    if (helper.page && typeof helper.page.evaluate === 'function') {
      return await helper.page.evaluate(fn, arg)
    }
    if (helper.cdp && typeof helper.cdp.send === 'function') {
      const expr = `(${fn.toString()})(${JSON.stringify(arg)})`
      await helper.cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true }, helper.sessionId)
      return
    }
    if (helper.browser && typeof helper.browser.execute === 'function' && !helper.isApp) {
      return await helper.browser.execute(fn, arg)
    }
  } catch {
    // Non-web contexts (e.g. native Appium) skip DOM styling/masking cleanly
  }
}

async function applyGenericPagePrep(helper, { css, maskSelectors, maskColor }) {
  if (!css && !maskSelectors.length) return () => Promise.resolve()

  await evalInGenericHelper(
    helper,
    ({ styleAttr, maskAttr, cssText, selectors, color }) => {
      if (cssText) {
        const styleEl = document.createElement('style')
        styleEl.setAttribute(styleAttr, 'true')
        styleEl.textContent = cssText
        ;(document.head || document.documentElement).appendChild(styleEl)
      }
      if (selectors.length) {
        for (const selector of selectors) {
          let nodes
          try {
            nodes = document.querySelectorAll(selector)
          } catch {
            continue
          }
          for (const node of nodes) {
            const rect = node.getBoundingClientRect()
            if (rect.width <= 0 || rect.height <= 0) continue
            const overlay = document.createElement('div')
            overlay.setAttribute(maskAttr, 'true')
            Object.assign(overlay.style, {
              position: 'fixed',
              left: `${rect.left}px`,
              top: `${rect.top}px`,
              width: `${rect.width}px`,
              height: `${rect.height}px`,
              background: color,
              zIndex: '2147483647',
              pointerEvents: 'none',
            })
            document.documentElement.appendChild(overlay)
          }
        }
      }
    },
    {
      styleAttr: SNAPSHOT_STYLE_ATTR,
      maskAttr: SNAPSHOT_MASK_ATTR,
      cssText: css,
      selectors: maskSelectors,
      color: maskColor || '#FF00FF',
    },
  )

  return () =>
    evalInGenericHelper(
      helper,
      ({ styleAttr, maskAttr }) => {
        document.querySelectorAll(`[${styleAttr}], [${maskAttr}]`).forEach(el => el.remove())
      },
      { styleAttr: SNAPSHOT_STYLE_ATTR, maskAttr: SNAPSHOT_MASK_ATTR },
    )
}

async function captureBufferGeneric(helper, { locator, fullPage, clip, omitBackground, screenshotType }) {
  if (helper.capabilities?.screenshot === false) {
    throw new Error(`Cannot take visual snapshot: helper "${helper.constructor?.name}" does not support screenshots`)
  }

  // 1. Puppeteer helper (native Buffer capture, supports png & webp)
  if (helper.page && typeof helper.page.screenshot === 'function') {
    if (helper.page.isClosed?.()) {
      throw new Error('Cannot take visual snapshot: browser page is not open')
    }
    if (locator) {
      const elements = await helper._locate(locator)
      if (!elements || elements.length === 0) {
        throw new Error(`Element "${typeof locator === 'string' ? locator : JSON.stringify(locator)}" was not found for visual snapshot`)
      }
      const buf = await elements[0].screenshot({ type: screenshotType, omitBackground })
      return Buffer.from(buf)
    }
    const buf = await helper.page.screenshot({
      type: screenshotType,
      fullPage: Boolean(fullPage),
      clip,
      omitBackground,
    })
    return Buffer.from(buf)
  }

  // 2. CDPBrowser and subclasses (Obscura, Lightpanda, Moli, Kitesurf)
  if (helper.cdp && typeof helper.cdp.send === 'function') {
    if (screenshotType !== 'png') {
      throw new Error(`Helper "${helper.constructor?.name}" only supports '.png' visual snapshots`)
    }
    if (locator && typeof helper._run === 'function' && typeof helper._candidates === 'function') {
      const res = await helper._run(helper._candidates(locator), 'rect')
      if (!res?.found) {
        throw new Error(`Element "${typeof locator === 'string' ? locator : JSON.stringify(locator)}" was not found for visual snapshot`)
      }
      const { x, y, width, height } = res.result
      const shot = await helper.cdp.send('Page.captureScreenshot', { format: 'png', clip: { x, y, width, height, scale: 1 } }, helper.sessionId)
      return Buffer.from(shot.data, 'base64')
    }
    const params = { format: 'png' }
    if (fullPage) params.captureBeyondViewport = true
    if (clip) params.clip = { ...clip, scale: 1 }
    const shot = await helper.cdp.send('Page.captureScreenshot', params, helper.sessionId)
    return Buffer.from(shot.data, 'base64')
  }

  // 3. WebDriver / Appium direct base64 screenshot when available
  if (helper.browser && !locator && !fullPage && typeof helper.browser.takeScreenshot === 'function') {
    if (screenshotType !== 'png') {
      throw new Error(`Helper "${helper.constructor?.name}" only supports '.png' visual snapshots`)
    }
    const b64 = await helper.browser.takeScreenshot()
    return Buffer.from(b64, 'base64')
  }

  // 4. Universal fallback using helper.saveElementScreenshot / helper.saveScreenshot
  if (screenshotType !== 'png') {
    throw new Error(`Helper "${helper.constructor?.name}" only supports '.png' visual snapshots`)
  }
  const tmpFile = path.join(os.tmpdir(), `codecept-snapshot-${randomUUID()}.png`)
  try {
    if (locator) {
      if (typeof helper.saveElementScreenshot !== 'function') {
        throw new Error(`Helper "${helper.constructor?.name}" does not support element screenshots`)
      }
      await helper.saveElementScreenshot(locator, tmpFile)
    } else {
      if (typeof helper.saveScreenshot !== 'function') {
        throw new Error(`Helper "${helper.constructor?.name}" does not support screenshots`)
      }
      await helper.saveScreenshot(tmpFile, Boolean(fullPage))
    }
    if (!fs.existsSync(tmpFile)) {
      throw new Error(`Helper "${helper.constructor?.name}" did not write a screenshot file`)
    }
    return fs.readFileSync(tmpFile)
  } finally {
    if (fs.existsSync(tmpFile)) {
      try {
        fs.unlinkSync(tmpFile)
      } catch {
        // ignore cleanup error
      }
    }
  }
}

/**
 * Built-in multi-helper visual backend (for Puppeteer, WebDriver, Appium, CDPBrowser/Obscura/Lightpanda/Moli/Kitesurf,
 * and custom helpers): runs a Playwright-style stability polling loop + DOM style/mask prep + pure-Node PNG comparison.
 */
export async function captureAndCompareGeneric({ helper, locator, expected, options, style, timeout, screenshotType, mimeType }) {
  const css = buildInjectedCss({ animations: options.animations, caret: options.caret, style })
  const maskSelectors = extractMaskCssSelectors(options.mask)
  const cleanup = await applyGenericPagePrep(helper, { css, maskSelectors, maskColor: options.maskColor })

  const compare = async (actualBuf, expectedBuf) => {
    if (mimeType === 'image/png' && !options.comparator) {
      return comparePngBuffers(actualBuf, expectedBuf, options)
    }
    return compareData(actualBuf, expectedBuf, mimeType, options, { preferPlaywright: true })
  }

  const deadline = Date.now() + Math.max(0, timeout ?? 5000)
  const intervals = [...POLL_INTERVALS_MS]

  try {
    const captureOnce = () =>
      captureBufferGeneric(helper, {
        locator,
        fullPage: options.fullPage,
        clip: options.clip,
        omitBackground: options.omitBackground,
        screenshotType,
      })

    const first = await captureOnce()
    let firstMismatch = null
    if (expected) {
      firstMismatch = await compare(first, expected)
      if (!firstMismatch) return {}
    }

    let stable = first
    let lastMismatch = firstMismatch ? { ...firstMismatch, actual: first } : null

    while (true) {
      const waitMs = intervals.length ? intervals.shift() : 1000
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        return {
          actual: stable,
          previous: lastMismatch?.previous,
          diff: lastMismatch?.diff,
          errorMessage: lastMismatch?.errorMessage || `Timed out after ${timeout}ms waiting for screenshot to stabilize.`,
          timedOut: true,
        }
      }
      if (waitMs > 0) {
        await new Promise(resolve => setTimeout(resolve, Math.min(waitMs, remaining)))
      }

      const next = await captureOnce()
      const previous = stable
      stable = next

      const stabilityDiff = await compare(next, previous)
      if (!stabilityDiff) break

      lastMismatch = { ...stabilityDiff, actual: next, previous }
    }

    if (!expected) {
      return { actual: stable }
    }

    const finalMismatch = stable.equals(first) ? firstMismatch : await compare(stable, expected)
    if (!finalMismatch) return {}

    return {
      actual: stable,
      diff: finalMismatch.diff,
      errorMessage: finalMismatch.errorMessage,
    }
  } finally {
    await cleanup()
  }
}
