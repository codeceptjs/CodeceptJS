import { createHash } from 'crypto'
import path from 'path'
import store from '../store.js'

export const VALID_UPDATE_MODES = ['default', 'all', 'changed', 'missing', 'none']
const VALID_UPDATE_MODE_SET = new Set(VALID_UPDATE_MODES)
const MAX_TITLE_SEGMENT_LENGTH = 100

export function sanitizeForFilePath(segment) {
  return String(segment || '')
    .replace(/[\x00-\x2C\x2E-\x2F\x3A-\x40\x5B-\x60\x7B-\x7F]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export function addSuffixToFilePath(filePath, suffix) {
  const dirname = path.dirname(filePath)
  const ext = path.extname(filePath)
  const base = path.basename(filePath, ext)
  return path.join(dirname, `${base}${suffix}${ext}`)
}

export function getMimeTypeForPath(filePath) {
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
  if (!VALID_UPDATE_MODE_SET.has(normalized)) {
    throw new Error(`Invalid updateSnapshots mode "${raw}" from ${source}. Expected one of: ${VALID_UPDATE_MODES.join(', ')}`)
  }
  return normalized
}

/**
 * Resolves effective snapshot update mode with precedence:
 * per-call option > CLI plugin arg (`-p snapshots:update[=mode]`) > `CODECEPT_UPDATE_SNAPSHOTS` env > plugin config > default (`'none'` in CI, `'default'` locally).
 */
export function resolveUpdateSnapshotsMode({ optionValue, cliValue, envValue = process.env.CODECEPT_UPDATE_SNAPSHOTS, configValue } = {}) {
  const fromOption = normalizeUpdateMode(optionValue, 'step options')
  if (fromOption) return fromOption

  const fromCli = normalizeUpdateMode(cliValue, '-p snapshots')
  if (fromCli) return fromCli

  const fromEnv = normalizeUpdateMode(envValue, 'CODECEPT_UPDATE_SNAPSHOTS')
  if (fromEnv) return fromEnv

  const fromConfig = normalizeUpdateMode(configValue, 'snapshots plugin config')
  if (fromConfig) return fromConfig

  return process.env.CI ? 'none' : 'default'
}

/**
 * Tracks auto-incrementing unnamed snapshot indexes per test attempt while deduplicating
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
  sanitize = sanitizeForFilePath,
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

  const projectName = sanitize(snapshotConfig.projectName || browser || 'default')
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
