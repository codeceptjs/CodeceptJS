import fs from 'fs'
import path from 'path'
import output from '../output.js'
import store from '../store.js'
import { addSuffixToFilePath, createSnapshotTracker, determineFileExtension, getMimeTypeForPath, parseSnapshotArgs, resolveSnapshotPaths, resolveUpdateSnapshotsMode, sanitizeForFilePath } from './paths.js'
import { buffersOrStringsDiffer, compareData, comparePngBuffers, decodePng, encodePng, tryLoadPlaywrightCore } from './comparator.js'
import { captureAndCompareGeneric, captureAndComparePlaywright, inferProjectName, isPlaywrightHelper, resolveActingHelper } from './backends.js'

const DEFAULT_SCREENSHOT_TYPE = 'png'
const SCREENSHOT_MIME_TO_TYPE = {
  'image/png': 'png',
  'image/webp': 'webp',
}
const PLUGIN_ONLY_OPTIONS = ['signal', 'dir', 'pathTemplate', 'projectName', 'updateSnapshots', 'update', 'name', 'helper', 'enabled', '_args', 'runInWorker', 'runInWorkers', 'runInParent', 'runInMain']

export {
  addSuffixToFilePath,
  compareData,
  comparePngBuffers,
  createSnapshotTracker,
  decodePng,
  determineFileExtension,
  encodePng,
  getMimeTypeForPath,
  inferProjectName,
  isPlaywrightHelper,
  parseSnapshotArgs,
  resolveActingHelper,
  resolveSnapshotPaths,
  resolveUpdateSnapshotsMode,
  sanitizeForFilePath,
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
  const artifactPrefix = `snapshot_${sanitizeForFilePath(keyBase)}`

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

/**
 * Captures and compares a page or element screenshot using Playwright's native visual snapshot engine
 * when Playwright is active, or the built-in stability + pure-Node PNG comparator for other helpers
 * (Puppeteer, WebDriver, Appium, CDPBrowser/Obscura/Lightpanda/Moli/Kitesurf, custom helpers).
 */
export async function matchVisualSnapshot({
  helper,
  locator = undefined,
  nameOrOptions = {},
  optOptions = {},
  test = store.currentTest,
  snapshotConfig = {},
  cliUpdateSnapshots = undefined,
  codeceptDir = store.codeceptDir || process.cwd(),
  outputDir = store.outputDir || path.join(codeceptDir, 'output'),
  tracker,
}) {
  if (!helper) {
    throw new Error('Cannot take visual snapshot: no active browser helper found (configure Playwright, Puppeteer, WebDriver, CDPBrowser, or Appium)')
  }

  const usePlaywright = isPlaywrightHelper(helper)
  const pwCore = usePlaywright ? await tryLoadPlaywrightCore() : null
  const sanitize = pwCore?.sanitizeForFilePath || sanitizeForFilePath
  const addSuffix = pwCore?.addSuffixToFilePath || addSuffixToFilePath
  const getMime = pwCore?.getMimeTypeForPath || getMimeTypeForPath

  const { name, options: callOptions } = parseSnapshotArgs(nameOrOptions, optOptions)
  const filteredConfigOptions = { ...snapshotConfig }
  for (const prop of PLUGIN_ONLY_OPTIONS) {
    delete filteredConfigOptions[prop]
  }

  const mergedOptions = {
    ...filteredConfigOptions,
    ...callOptions,
  }
  validateComparisonOptions(mergedOptions)

  const defaultExt = mergedOptions.type === 'webp' ? '.webp' : `.${DEFAULT_SCREENSHOT_TYPE}`
  const browserName = inferProjectName(helper, snapshotConfig)
  const paths = resolveSnapshotPaths({
    name,
    defaultExtension: defaultExt,
    test,
    browser: browserName,
    snapshotConfig,
    codeceptDir,
    outputDir,
    tracker,
    sanitize,
  })

  const mimeType = getMime(path.basename(paths.absoluteSnapshotPath)) || 'application/octet-stream'
  const screenshotType = SCREENSHOT_MIME_TO_TYPE[mimeType]
  if (!screenshotType) {
    throw new Error(`Screenshot name "${path.basename(paths.absoluteSnapshotPath)}" must have a '.png' or '.webp' extension`)
  }

  const updateSnapshots = resolveUpdateSnapshotsMode({
    optionValue: callOptions.updateSnapshots,
    cliValue: cliUpdateSnapshots,
    configValue: snapshotConfig.updateSnapshots,
  })

  const hasSnapshot = fs.existsSync(paths.absoluteSnapshotPath)
  if (!hasSnapshot && updateSnapshots === 'none') {
    throw new Error(`A snapshot doesn't exist at ${paths.absoluteSnapshotPath}.`)
  }

  const style = await loadScreenshotStyles(mergedOptions.stylePath, codeceptDir)
  const timeout = mergedOptions.timeout ?? helper.options?.timeout ?? 5000
  const runBackend = usePlaywright ? captureAndComparePlaywright : captureAndCompareGeneric

  if (!hasSnapshot) {
    const result = await runBackend({
      helper,
      locator,
      expected: undefined,
      options: mergedOptions,
      style,
      timeout,
      screenshotType,
      mimeType,
    })

    if (result.errorMessage) {
      const artifacts = buildDiffArtifacts({
        outputBasePath: paths.outputBasePath,
        relativeOutputPath: paths.relativeOutputPath,
        expectedPath: paths.absoluteSnapshotPath,
        addSuffix,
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
    const actualPath = addSuffix(paths.outputBasePath, '-actual')
    writeFileEnsureDir(actualPath, result.actual)
    attachTestArtifact(test, `snapshot_${sanitizeForFilePath(paths.relativeOutputPath.slice(0, -paths.extension.length))}_expected`, paths.absoluteSnapshotPath)

    const message = `A snapshot doesn't exist at ${paths.absoluteSnapshotPath}, writing actual.`
    if (updateSnapshots === 'all' || updateSnapshots === 'changed' || updateSnapshots === 'missing') {
      output.print(message)
      return
    }
    throw new Error(message)
  }

  const expected = await fs.promises.readFile(paths.absoluteSnapshotPath)
  const result = await runBackend({
    helper,
    locator,
    expected: updateSnapshots === 'all' ? undefined : expected,
    options: mergedOptions,
    style,
    timeout,
    screenshotType,
    mimeType,
  })

  const writeUpdatedBaseline = actualBuffer => {
    writeFileEnsureDir(paths.absoluteSnapshotPath, actualBuffer)
    const actualPath = addSuffix(paths.outputBasePath, '-actual')
    writeFileEnsureDir(actualPath, actualBuffer)
    output.print(`${paths.absoluteSnapshotPath} is re-generated, writing actual.`)
  }

  if (!result.errorMessage) {
    if (updateSnapshots === 'all' && result.actual && buffersOrStringsDiffer(result.actual, expected)) {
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
    addSuffix,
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
}

/**
 * Compares arbitrary text or binary data against a baseline snapshot file.
 * Uses Playwright's native comparator when Playwright is active/installed, or the built-in comparator otherwise.
 */
export async function matchDataSnapshot({
  actual,
  helper = null,
  nameOrOptions = {},
  optOptions = {},
  test = store.currentTest,
  snapshotConfig = {},
  cliUpdateSnapshots = undefined,
  codeceptDir = store.codeceptDir || process.cwd(),
  outputDir = store.outputDir || path.join(codeceptDir, 'output'),
  tracker,
}) {
  if (typeof actual !== 'string' && !Buffer.isBuffer(actual)) {
    throw new Error('matchSnapshot() requires a string or Buffer value')
  }

  const preferPlaywright = !helper || isPlaywrightHelper(helper)
  const pwCore = preferPlaywright ? await tryLoadPlaywrightCore() : null
  const sanitize = pwCore?.sanitizeForFilePath || sanitizeForFilePath
  const addSuffix = pwCore?.addSuffixToFilePath || addSuffixToFilePath
  const getMime = pwCore?.getMimeTypeForPath || getMimeTypeForPath

  const { name, options: callOptions } = parseSnapshotArgs(nameOrOptions, optOptions)
  const mergedOptions = {
    ...snapshotConfig,
    ...callOptions,
  }
  validateComparisonOptions(mergedOptions)

  const browserName = inferProjectName(helper, snapshotConfig)
  const paths = resolveSnapshotPaths({
    name,
    defaultExtension: `.${determineFileExtension(actual)}`,
    test,
    browser: browserName,
    snapshotConfig,
    codeceptDir,
    outputDir,
    tracker,
    sanitize,
  })

  const mimeType = getMime(path.basename(paths.absoluteSnapshotPath)) || 'application/octet-stream'
  const kind = mimeType.startsWith('image/') ? 'Screenshot' : 'Snapshot'
  const updateSnapshots = resolveUpdateSnapshotsMode({
    optionValue: callOptions.updateSnapshots,
    cliValue: cliUpdateSnapshots,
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
    if (!buffersOrStringsDiffer(actual, expected)) return
    writeFileEnsureDir(paths.absoluteSnapshotPath, actual)
    output.print(`${paths.absoluteSnapshotPath} is not the same, writing actual.`)
    return
  }

  const comparison = await compareData(actual, expected, mimeType, mergedOptions, { preferPlaywright })
  if (!comparison) return

  if (updateSnapshots === 'changed') {
    writeFileEnsureDir(paths.absoluteSnapshotPath, actual)
    output.print(`${paths.absoluteSnapshotPath} does not match, writing actual.`)
    return
  }

  const artifacts = buildDiffArtifacts({
    outputBasePath: paths.outputBasePath,
    relativeOutputPath: paths.relativeOutputPath,
    expectedPath: paths.absoluteSnapshotPath,
    addSuffix,
    test,
    actual,
    expected,
    diff: comparison.diff,
  })

  throw formatSnapshotMismatchError({
    kind,
    expectedPath: paths.absoluteSnapshotPath,
    errorMessage: comparison.errorMessage,
    artifacts,
  })
}
