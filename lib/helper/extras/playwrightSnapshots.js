import { createHash } from 'crypto'
import fs from 'fs'
import path from 'path'
import output from '../../output.js'
import store from '../../store.js'

const VALID_UPDATE_MODES = new Set(['default', 'all', 'changed', 'missing', 'none'])
const MAX_TITLE_SEGMENT_LENGTH = 100
const DEFAULT_SCREENSHOT_TYPE = 'png'
const SCREENSHOT_MIME_TO_TYPE = {
  'image/png': 'png',
  'image/webp': 'webp',
}
const NON_CONFIG_SCREENSHOT_OPTIONS = ['signal', 'dir', 'pathTemplate', 'projectName', 'updateSnapshots', 'name']

let cachedCoreBundle = null

async function loadPlaywrightCore() {
  if (cachedCoreBundle) return cachedCoreBundle

  let bundle
  try {
    const mod = await import('playwright-core/lib/coreBundle')
    bundle = mod.default || mod
  } catch (err) {
    throw new Error(`Playwright native visual snapshots require "playwright" (with playwright-core). Failed to load playwright-core: ${err.message}`)
  }

  cachedCoreBundle = {
    compareBuffersOrStrings: bundle.utils?.compareBuffersOrStrings,
    getComparator: bundle.utils?.getComparator,
    addSuffixToFilePath: bundle.utils?.addSuffixToFilePath || defaultAddSuffixToFilePath,
    sanitizeForFilePath: bundle.utils?.sanitizeForFilePath || defaultSanitizeForFilePath,
    getMimeTypeForPath: bundle.iso?.getMimeTypeForPath || defaultGetMimeTypeForPath,
  }

  if (typeof cachedCoreBundle.getComparator !== 'function') {
    throw new Error('Installed playwright-core does not expose getComparator; upgrade playwright to a supported version.')
  }

  return cachedCoreBundle
}

function defaultSanitizeForFilePath(segment) {
  return String(segment || '')
    .replace(/[\x00-\x2C\x2E-\x2F\x3A-\x40\x5B-\x60\x7B-\x7F]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

function defaultAddSuffixToFilePath(filePath, suffix) {
  const dirname = path.dirname(filePath)
  const ext = path.extname(filePath)
  const base = path.basename(filePath, ext)
  return path.join(dirname, `${base}${suffix}${ext}`)
}

function defaultGetMimeTypeForPath(filePath) {
  const ext = path.extname(filePath).toLowerCase()
  switch (ext) {
    case '.png':
      return 'image/png'
    case '.webp':
      return 'image/webp'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    case '.txt':
    case '.md':
    case '.yml':
    case '.yaml':
    case '.html':
    case '.css':
    case '.js':
    case '.ts':
    case '.json':
    case '.xml':
    case '.svg':
      return 'text/plain'
    default:
      return 'application/octet-stream'
  }
}

function compareMagicBytes(buf, magicBytes) {
  if (!Buffer.isBuffer(buf) || buf.length < magicBytes.length) return false
  return Buffer.compare(Buffer.from(magicBytes), buf.subarray(0, magicBytes.length)) === 0
}

export function determineFileExtension(value) {
  if (typeof value === 'string') return 'txt'
  if (compareMagicBytes(value, [137, 80, 78, 71, 13, 10, 26, 10])) return 'png'
  if (compareMagicBytes(value, [255, 216, 255])) return 'jpg'
  if (Buffer.isBuffer(value) && value.length >= 12 && value.subarray(0, 4).toString('ascii') === 'RIFF' && value.subarray(8, 12).toString('ascii') === 'WEBP') {
    return 'webp'
  }
  return 'dat'
}

function normalizeUpdateMode(raw, source) {
  if (raw === undefined || raw === null) return undefined
  if (raw === true || raw === '' || raw === 'true' || raw === '1') return 'all'
  if (raw === false || raw === 'false' || raw === '0') return 'none'
  const normalized = String(raw).trim().toLowerCase()
  if (!VALID_UPDATE_MODES.has(normalized)) {
    throw new Error(`Invalid updateSnapshots mode "${raw}" from ${source}. Expected one of: ${[...VALID_UPDATE_MODES].join(', ')}`)
  }
  return normalized
}

/**
 * Resolves effective Playwright updateSnapshots mode with precedence:
 * per-call option > CLI flag (`store.updateSnapshots`) > `CODECEPT_UPDATE_SNAPSHOTS` env > helper config > default (`'none'` in CI, `'default'` locally).
 */
export function resolveUpdateSnapshotsMode({ optionValue, cliValue = store.updateSnapshots, envValue = process.env.CODECEPT_UPDATE_SNAPSHOTS, configValue } = {}) {
  const fromOption = normalizeUpdateMode(optionValue, 'step options')
  if (fromOption) return fromOption

  const fromCli = normalizeUpdateMode(cliValue, '--update-snapshots')
  if (fromCli) return fromCli

  const fromEnv = normalizeUpdateMode(envValue, 'CODECEPT_UPDATE_SNAPSHOTS')
  if (fromEnv) return fromEnv

  const fromConfig = normalizeUpdateMode(configValue, 'Playwright snapshots config')
  if (fromConfig) return fromConfig

  return process.env.CI ? 'none' : 'default'
}

/**
 * Tracks auto-incrementing unnamed snapshot indexes per test attempt, while deduplicating
 * retries of the same CodeceptJS Step so `retryFailedStep` keeps comparing the same snapshot index.
 */
export function createSnapshotTracker() {
  let unnamedCount = 0
  let stepIndexes = new WeakMap()

  return {
    reset() {
      unnamedCount = 0
      stepIndexes = new WeakMap()
    },
    nextIndex(currentStep = store.currentStep) {
      if (currentStep && typeof currentStep === 'object') {
        if (stepIndexes.has(currentStep)) {
          return stepIndexes.get(currentStep)
        }
        unnamedCount += 1
        stepIndexes.set(currentStep, unnamedCount)
        return unnamedCount
      }
      unnamedCount += 1
      return unnamedCount
    },
  }
}

export function parseSnapshotArgs(nameOrOptions = {}, optOptions = {}) {
  if (typeof nameOrOptions === 'string' || Array.isArray(nameOrOptions)) {
    return {
      name: nameOrOptions,
      options: { ...optOptions },
    }
  }
  const { name, ...options } = nameOrOptions || {}
  return {
    name,
    options,
  }
}

function sanitizeTitleForSnapshot(rawTitle, sanitize) {
  const cleaned = sanitize(rawTitle) || 'snapshot'
  if (cleaned.length <= MAX_TITLE_SEGMENT_LENGTH) return cleaned

  const hash = createHash('sha256').update(rawTitle).digest('hex').slice(0, 10)
  return `${cleaned.slice(0, MAX_TITLE_SEGMENT_LENGTH - 11)}-${hash}`
}

function normalizeRelativeNameParts(name, sanitize) {
  const rawParts = Array.isArray(name) ? name : String(name).split(/[\\/]+/)
  const parts = rawParts.filter(part => part && part !== '.' && part !== '..')
  if (!parts.length) return []

  const last = parts.pop()
  const ext = path.extname(last)
  const stem = ext ? last.slice(0, -ext.length) : last

  const sanitizedDirs = parts.map(part => sanitize(part) || 'dir')
  const sanitizedStem = sanitize(stem) || 'snapshot'
  return [...sanitizedDirs, `${sanitizedStem}${ext}`]
}

function applyTemplate(template, tokens) {
  return template.replace(/\{(-?)([a-zA-Z]+)\}/g, (match, dash, key) => {
    if (!Object.hasOwn(tokens, key)) return match
    const val = tokens[key]
    if (!val) return ''
    return dash ? `-${val}` : val
  })
}

/**
 * Resolves Playwright-compatible baseline snapshot path and diagnostic output path for both
 * Gherkin `.feature` scenarios (including Scenario Outlines) and regular `.js`/`.ts` BDD tests.
 */
export function resolveSnapshotPaths({
  name,
  defaultExtension,
  test,
  browser = 'chromium',
  snapshotConfig = {},
  codeceptDir = store.codeceptDir || process.cwd(),
  outputDir = store.outputDir || path.join(codeceptDir, 'output'),
  tracker,
  sanitize = defaultSanitizeForFilePath,
}) {
  const testFile = test?.file || test?.parent?.file || ''
  const resolvedTestFile = testFile ? (path.isAbsolute(testFile) ? testFile : path.resolve(codeceptDir, testFile)) : ''
  const testFileName = resolvedTestFile ? path.basename(resolvedTestFile) : 'snapshots'
  const testFileDir = resolvedTestFile ? path.relative(codeceptDir, path.dirname(resolvedTestFile)) : ''
  const testFilePath = resolvedTestFile ? path.relative(codeceptDir, resolvedTestFile) : testFileName

  const suiteTitle = test?.parent?.title || ''
  const scenarioTitle = test?.title || 'test'
  const rawFullTitle = [suiteTitle, scenarioTitle].filter(Boolean).join(' ')
  const baseTestName = sanitizeTitleForSnapshot(rawFullTitle, sanitize).toLowerCase()
  // Include Gherkin Scenario Outline example index so rows whose values sanitize identically (e.g. "/" vs "?") stay distinct
  const testName = test?.example?.index ? `${baseTestName}-example-${test.example.index}` : baseTestName

  const projectName = sanitize(snapshotConfig.projectName || browser || 'chromium')
  const platform = sanitize(process.platform)
  const normalizedDefaultExt = defaultExtension.startsWith('.') ? defaultExtension : `.${defaultExtension}`

  let argPath
  let ext
  if (name !== undefined && name !== null && (!Array.isArray(name) || name.length > 0) && String(name).trim() !== '') {
    const parts = normalizeRelativeNameParts(name, sanitize)
    const filePart = parts.pop() || 'snapshot'
    const parsedExt = path.extname(filePart)
    ext = parsedExt || normalizedDefaultExt
    const stem = parsedExt ? filePart.slice(0, -parsedExt.length) : filePart
    argPath = [...parts, stem].join(path.sep)
  } else {
    const index = tracker ? tracker.nextIndex() : 1
    ext = normalizedDefaultExt
    argPath = `${testName}-${index}`
  }

  const argDir = path.dirname(argPath)
  const argStem = path.basename(argPath)
  const scopedFileName = [argStem, projectName, platform].filter(Boolean).join('-') + ext

  let absoluteSnapshotPath
  if (snapshotConfig.pathTemplate) {
    const snapshotDirBase = snapshotConfig.dir ? path.resolve(codeceptDir, snapshotConfig.dir) : codeceptDir
    const rendered = applyTemplate(snapshotConfig.pathTemplate, {
      snapshotDir: snapshotDirBase,
      testDir: codeceptDir,
      testFileDir,
      testFileName,
      testFilePath,
      testName,
      arg: argPath,
      projectName,
      platform,
      snapshotSuffix: platform,
      ext,
    })
    absoluteSnapshotPath = path.resolve(codeceptDir, rendered)
  } else {
    const snapshotBaseDir = snapshotConfig.dir
      ? path.resolve(codeceptDir, snapshotConfig.dir, `${testFileName}-snapshots`)
      : resolvedTestFile
        ? path.join(path.dirname(resolvedTestFile), `${testFileName}-snapshots`)
        : path.join(codeceptDir, '__snapshots__')

    absoluteSnapshotPath = argDir && argDir !== '.' ? path.join(snapshotBaseDir, argDir, scopedFileName) : path.join(snapshotBaseDir, scopedFileName)
  }

  const relativeOutputPath = argDir && argDir !== '.' ? path.join(sanitize(testFileName) || 'snapshots', argDir, scopedFileName) : path.join(sanitize(testFileName) || 'snapshots', scopedFileName)
  const outputBasePath = path.join(outputDir, 'snapshots', relativeOutputPath)

  return {
    absoluteSnapshotPath,
    relativeOutputPath,
    outputBasePath,
    extension: ext,
    displayName: Array.isArray(name) ? name.join(path.sep) : name || path.basename(absoluteSnapshotPath),
  }
}

function writeFileEnsureDir(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
  fs.writeFileSync(filePath, content)
}

async function loadScreenshotStyles(stylePath, codeceptDir) {
  if (!stylePath) return undefined
  const paths = Array.isArray(stylePath) ? stylePath : [stylePath]
  const baseDir = codeceptDir || process.cwd()
  const styles = await Promise.all(
    paths.map(async entry => {
      const resolved = path.isAbsolute(entry) ? entry : path.resolve(baseDir, entry)
      const css = await fs.promises.readFile(resolved, 'utf8')
      return css.trim()
    }),
  )
  return styles.filter(Boolean).join('\n') || undefined
}

function validateComparisonOptions(options) {
  if (options.maxDiffPixels !== undefined && (!Number.isInteger(options.maxDiffPixels) || options.maxDiffPixels < 0)) {
    throw new Error('`maxDiffPixels` option value must be a non-negative integer')
  }
  if (options.maxDiffPixelRatio !== undefined && (typeof options.maxDiffPixelRatio !== 'number' || options.maxDiffPixelRatio < 0 || options.maxDiffPixelRatio > 1)) {
    throw new Error('`maxDiffPixelRatio` option value must be between 0 and 1')
  }
  if (options.threshold !== undefined && (typeof options.threshold !== 'number' || options.threshold < 0 || options.threshold > 1)) {
    throw new Error('`threshold` option value must be between 0 and 1')
  }
}

function attachTestArtifact(test, key, filePath) {
  if (!test || !filePath) return
  if (!test.artifacts) test.artifacts = {}
  test.artifacts[key] = filePath
}

function buildDiffArtifacts({ outputBasePath, relativeOutputPath, expectedPath, addSuffix, test, actual, expected, previous, diff }) {
  const saved = {}
  const ext = path.extname(relativeOutputPath || outputBasePath)
  const keyBase = (relativeOutputPath || path.basename(outputBasePath)).slice(0, ext ? -ext.length : undefined)
  const artifactPrefix = `snapshot_${defaultSanitizeForFilePath(keyBase)}`

  if (expected !== undefined) {
    const expectedCopyPath = addSuffix(outputBasePath, '-expected')
    writeFileEnsureDir(expectedCopyPath, expected)
    saved.expected = expectedPath
    attachTestArtifact(test, `${artifactPrefix}_expected`, expectedCopyPath)
  }
  if (actual !== undefined) {
    const actualPath = addSuffix(outputBasePath, '-actual')
    writeFileEnsureDir(actualPath, actual)
    saved.actual = actualPath
    attachTestArtifact(test, `${artifactPrefix}_actual`, actualPath)
  }
  if (diff !== undefined) {
    const diffPath = addSuffix(outputBasePath, '-diff')
    writeFileEnsureDir(diffPath, diff)
    saved.diff = diffPath
    attachTestArtifact(test, `${artifactPrefix}_diff`, diffPath)
  }
  if (previous !== undefined) {
    const previousPath = addSuffix(outputBasePath, '-previous')
    writeFileEnsureDir(previousPath, previous)
    saved.previous = previousPath
    attachTestArtifact(test, `${artifactPrefix}_previous`, previousPath)
  }
  return saved
}

function formatSnapshotMismatchError({ kind, expectedPath, errorMessage, artifacts, log }) {
  const lines = [`${kind} comparison failed:`, '', `  ${errorMessage}`, '', `  Expected: ${expectedPath}`]
  if (artifacts.actual) lines.push(`  Received: ${artifacts.actual}`)
  if (artifacts.diff) lines.push(`  Diff:     ${artifacts.diff}`)
  if (artifacts.previous) lines.push(`  Previous: ${artifacts.previous}`)
  if (Array.isArray(log) && log.length) {
    lines.push('', '  Call log:', ...log.map(entry => `    - ${entry}`))
  }
  return new Error(lines.join('\n'))
}

async function captureWithFallback(page, locator, expectScreenshotOptions, comparator) {
  if (typeof page._expectScreenshot === 'function') {
    return page._expectScreenshot(expectScreenshotOptions)
  }

  // Fallback if a future Playwright version removes the internal `_expectScreenshot` RPC
  const screenshotOpts = {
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
  const actual = locator ? await locator.screenshot(screenshotOpts) : await page.screenshot(screenshotOpts)
  if (!expectScreenshotOptions.expected) return { actual }

  const comparison = comparator(actual, expectScreenshotOptions.expected, expectScreenshotOptions)
  if (!comparison) return {}
  return {
    actual,
    diff: typeof comparison.diff === 'function' ? comparison.diff() : comparison.diff,
    errorMessage: comparison.errorMessage,
  }
}

/**
 * Executes a native Playwright visual screenshot snapshot comparison against a Page or Locator.
 */
export async function matchPlaywrightScreenshot({
  page,
  locator = undefined,
  nameOrOptions = {},
  optOptions = {},
  test = store.currentTest,
  browser = 'chromium',
  snapshotConfig = {},
  defaultTimeout = 5000,
  codeceptDir = store.codeceptDir || process.cwd(),
  outputDir = store.outputDir || path.join(codeceptDir, 'output'),
  tracker,
  resolveMaskLocator,
}) {
  if (!page || (typeof page.isClosed === 'function' && page.isClosed())) {
    throw new Error('Cannot take visual snapshot: Playwright page is not open')
  }

  const core = await loadPlaywrightCore()
  const { name, options: callOptions } = parseSnapshotArgs(nameOrOptions, optOptions)

  const filteredConfigOptions = { ...snapshotConfig }
  for (const prop of NON_CONFIG_SCREENSHOT_OPTIONS) {
    delete filteredConfigOptions[prop]
  }

  const mergedOptions = {
    ...filteredConfigOptions,
    ...callOptions,
  }
  validateComparisonOptions(mergedOptions)

  const defaultExt = mergedOptions.type === 'webp' ? '.webp' : `.${DEFAULT_SCREENSHOT_TYPE}`
  const paths = resolveSnapshotPaths({
    name,
    defaultExtension: defaultExt,
    test,
    browser,
    snapshotConfig,
    codeceptDir,
    outputDir,
    tracker,
    sanitize: core.sanitizeForFilePath,
  })

  const mimeType = core.getMimeTypeForPath(path.basename(paths.absoluteSnapshotPath)) || 'application/octet-stream'
  const screenshotType = SCREENSHOT_MIME_TO_TYPE[mimeType]
  if (!screenshotType) {
    throw new Error(`Screenshot name "${path.basename(paths.absoluteSnapshotPath)}" must have a '.png' or '.webp' extension`)
  }

  const updateSnapshots = resolveUpdateSnapshotsMode({
    optionValue: callOptions.updateSnapshots,
    configValue: snapshotConfig.updateSnapshots,
  })

  const hasSnapshot = fs.existsSync(paths.absoluteSnapshotPath)
  if (!hasSnapshot && updateSnapshots === 'none') {
    throw new Error(`A snapshot doesn't exist at ${paths.absoluteSnapshotPath}.`)
  }

  const style = await loadScreenshotStyles(mergedOptions.stylePath, codeceptDir)
  const rawMasks = mergedOptions.mask ? (Array.isArray(mergedOptions.mask) ? mergedOptions.mask : [mergedOptions.mask]) : undefined
  const resolvedMasks = rawMasks ? await Promise.all(rawMasks.map(item => (resolveMaskLocator ? resolveMaskLocator(item) : item))) : undefined

  const expectScreenshotOptions = {
    locator,
    animations: mergedOptions.animations ?? 'disabled',
    caret: mergedOptions.caret ?? 'hide',
    clip: mergedOptions.clip,
    fullPage: mergedOptions.fullPage,
    mask: resolvedMasks,
    maskColor: mergedOptions.maskColor,
    omitBackground: mergedOptions.omitBackground,
    scale: mergedOptions.scale ?? 'css',
    style,
    isNot: false,
    timeout: mergedOptions.timeout ?? defaultTimeout,
    type: screenshotType,
    comparator: mergedOptions.comparator,
    maxDiffPixels: mergedOptions.maxDiffPixels,
    maxDiffPixelRatio: mergedOptions.maxDiffPixelRatio,
    threshold: mergedOptions.threshold,
  }

  const comparator = core.getComparator(mimeType)
  const hasScreencastOverlays = typeof page.screencast?.hideOverlays === 'function' && typeof page.screencast?.showOverlays === 'function'
  if (hasScreencastOverlays) {
    await page.screencast.hideOverlays()
  }

  try {
    if (!hasSnapshot) {
      const result = await captureWithFallback(page, locator, expectScreenshotOptions, comparator)
      if (result.errorMessage) {
        const artifacts = buildDiffArtifacts({
          outputBasePath: paths.outputBasePath,
          relativeOutputPath: paths.relativeOutputPath,
          expectedPath: paths.absoluteSnapshotPath,
          addSuffix: core.addSuffixToFilePath,
          test,
          actual: result.actual,
          previous: result.previous,
          diff: result.diff,
        })
        throw formatSnapshotMismatchError({
          kind: 'Screenshot',
          expectedPath: paths.absoluteSnapshotPath,
          errorMessage: result.errorMessage,
          artifacts,
          log: result.log,
        })
      }

      writeFileEnsureDir(paths.absoluteSnapshotPath, result.actual)
      const actualPath = core.addSuffixToFilePath(paths.outputBasePath, '-actual')
      writeFileEnsureDir(actualPath, result.actual)
      attachTestArtifact(test, `snapshot_${defaultSanitizeForFilePath(path.basename(paths.outputBasePath, paths.extension))}_expected`, paths.absoluteSnapshotPath)

      const message = `A snapshot doesn't exist at ${paths.absoluteSnapshotPath}, writing actual.`
      if (updateSnapshots === 'all' || updateSnapshots === 'changed' || updateSnapshots === 'missing') {
        output.print(message)
        return
      }
      throw new Error(message)
    }

    const expected = await fs.promises.readFile(paths.absoluteSnapshotPath)
    expectScreenshotOptions.expected = updateSnapshots === 'all' ? undefined : expected

    const result = await captureWithFallback(page, locator, expectScreenshotOptions, comparator)

    const writeUpdatedBaseline = actualBuffer => {
      writeFileEnsureDir(paths.absoluteSnapshotPath, actualBuffer)
      const actualPath = core.addSuffixToFilePath(paths.outputBasePath, '-actual')
      writeFileEnsureDir(actualPath, actualBuffer)
      output.print(`${paths.absoluteSnapshotPath} is re-generated, writing actual.`)
    }

    if (!result.errorMessage) {
      if (updateSnapshots === 'all' && result.actual && core.compareBuffersOrStrings?.(result.actual, expected)) {
        writeUpdatedBaseline(result.actual)
      }
      return
    }

    if (updateSnapshots === 'changed' || updateSnapshots === 'all') {
      if (result.actual && !(result.timedOut && result.previous)) {
        writeUpdatedBaseline(result.actual)
        return
      }
    }

    const artifacts = buildDiffArtifacts({
      outputBasePath: paths.outputBasePath,
      relativeOutputPath: paths.relativeOutputPath,
      expectedPath: paths.absoluteSnapshotPath,
      addSuffix: core.addSuffixToFilePath,
      test,
      actual: result.actual,
      expected,
      previous: result.previous,
      diff: result.diff,
    })

    throw formatSnapshotMismatchError({
      kind: 'Screenshot',
      expectedPath: paths.absoluteSnapshotPath,
      errorMessage: result.errorMessage,
      artifacts,
      log: result.log,
    })
  } finally {
    if (hasScreencastOverlays) {
      await page.screencast.showOverlays()
    }
  }
}

/**
 * Executes a native Playwright text or binary snapshot comparison using playwright-core comparators.
 */
export async function matchPlaywrightDataSnapshot({
  actual,
  nameOrOptions = {},
  optOptions = {},
  test = store.currentTest,
  browser = 'chromium',
  snapshotConfig = {},
  codeceptDir = store.codeceptDir || process.cwd(),
  outputDir = store.outputDir || path.join(codeceptDir, 'output'),
  tracker,
}) {
  if (typeof actual !== 'string' && !Buffer.isBuffer(actual)) {
    throw new Error('matchSnapshot() requires a string or Buffer value')
  }

  const core = await loadPlaywrightCore()
  const { name, options: callOptions } = parseSnapshotArgs(nameOrOptions, optOptions)
  const mergedOptions = {
    ...snapshotConfig,
    ...callOptions,
  }
  validateComparisonOptions(mergedOptions)

  const paths = resolveSnapshotPaths({
    name,
    defaultExtension: `.${determineFileExtension(actual)}`,
    test,
    browser,
    snapshotConfig,
    codeceptDir,
    outputDir,
    tracker,
    sanitize: core.sanitizeForFilePath,
  })

  const mimeType = core.getMimeTypeForPath(path.basename(paths.absoluteSnapshotPath)) || 'application/octet-stream'
  const comparator = core.getComparator(mimeType)
  const kind = mimeType.startsWith('image/') ? 'Screenshot' : 'Snapshot'
  const updateSnapshots = resolveUpdateSnapshotsMode({
    optionValue: callOptions.updateSnapshots,
    configValue: snapshotConfig.updateSnapshots,
  })

  if (!fs.existsSync(paths.absoluteSnapshotPath)) {
    if (updateSnapshots === 'none') {
      throw new Error(`A snapshot doesn't exist at ${paths.absoluteSnapshotPath}.`)
    }
    writeFileEnsureDir(paths.absoluteSnapshotPath, actual)
    const message = `A snapshot doesn't exist at ${paths.absoluteSnapshotPath}, writing actual.`
    if (updateSnapshots === 'all' || updateSnapshots === 'changed' || updateSnapshots === 'missing') {
      output.print(message)
      return
    }
    throw new Error(message)
  }

  const expected = fs.readFileSync(paths.absoluteSnapshotPath)

  if (updateSnapshots === 'all') {
    if (!core.compareBuffersOrStrings?.(actual, expected)) return
    writeFileEnsureDir(paths.absoluteSnapshotPath, actual)
    output.print(`${paths.absoluteSnapshotPath} is not the same, writing actual.`)
    return
  }

  const comparison = comparator(actual, expected, mergedOptions)
  if (!comparison) return

  if (updateSnapshots === 'changed') {
    writeFileEnsureDir(paths.absoluteSnapshotPath, actual)
    output.print(`${paths.absoluteSnapshotPath} does not match, writing actual.`)
    return
  }

  const diffBuffer = typeof comparison.diff === 'function' ? comparison.diff() : comparison.diff
  const artifacts = buildDiffArtifacts({
    outputBasePath: paths.outputBasePath,
    relativeOutputPath: paths.relativeOutputPath,
    expectedPath: paths.absoluteSnapshotPath,
    addSuffix: core.addSuffixToFilePath,
    test,
    actual,
    expected,
    diff: diffBuffer,
  })

  throw formatSnapshotMismatchError({
    kind,
    expectedPath: paths.absoluteSnapshotPath,
    errorMessage: comparison.errorMessage,
    artifacts,
  })
}
