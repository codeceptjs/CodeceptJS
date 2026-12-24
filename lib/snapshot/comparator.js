import zlib from 'zlib'
import { addSuffixToFilePath, getMimeTypeForPath, sanitizeForFilePath } from './paths.js'

const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
const DEFAULT_THRESHOLD = 0.2
const MAX_YIQ_DELTA = 35215

let playwrightCorePromise = null

/**
 * Lazily attempts to load Playwright's bundled comparison utilities from `playwright-core`.
 * Returns `null` cleanly when Playwright is not installed (e.g. Puppeteer/WebDriver/CDP-only projects).
 */
export async function tryLoadPlaywrightCore() {
  if (!playwrightCorePromise) {
    playwrightCorePromise = import('playwright-core/lib/coreBundle')
      .then(mod => {
        const bundle = mod.default || mod
        if (typeof bundle?.utils?.getComparator !== 'function') return null
        return {
          compareBuffersOrStrings: bundle.utils.compareBuffersOrStrings,
          getComparator: bundle.utils.getComparator,
          addSuffixToFilePath: bundle.utils.addSuffixToFilePath || addSuffixToFilePath,
          sanitizeForFilePath: bundle.utils.sanitizeForFilePath || sanitizeForFilePath,
          getMimeTypeForPath: bundle.iso?.getMimeTypeForPath || getMimeTypeForPath,
        }
      })
      .catch(() => null)
  }
  return playwrightCorePromise
}

// --- Pure-Node PNG codec (zero external dependencies) ---

const CRC_TABLE = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
})()

function crc32(buf) {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  }
  return (c ^ 0xffffffff) >>> 0
}

function makePngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii')
  const lenBuf = Buffer.alloc(4)
  lenBuf.writeUInt32BE(data.length, 0)
  const crcInput = Buffer.concat([typeBuf, data])
  const crcBuf = Buffer.alloc(4)
  crcBuf.writeUInt32BE(crc32(crcInput), 0)
  return Buffer.concat([lenBuf, crcInput, crcBuf])
}

function paethPredictor(a, b, c) {
  const p = a + b - c
  const pa = Math.abs(p - a)
  const pb = Math.abs(p - b)
  const pc = Math.abs(p - c)
  if (pa <= pb && pa <= pc) return a
  if (pb <= pc) return b
  return c
}

/**
 * Decodes a standard non-interlaced 8-bit PNG buffer (Grayscale, RGB, Palette, Grayscale+Alpha, RGBA)
 * into `{ width, height, data: Uint8Array (RGBA) }`, or returns `null` if unsupported.
 */
export function decodePng(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return null
  }

  let width = 0
  let height = 0
  let bitDepth = 0
  let colorType = 0
  let interlace = 0
  let palette = null
  let trns = null
  const idatChunks = []

  let offset = 8
  while (offset + 12 <= buffer.length) {
    const length = buffer.readUInt32BE(offset)
    const type = buffer.subarray(offset + 4, offset + 8).toString('ascii')
    const dataStart = offset + 8
    const dataEnd = dataStart + length
    if (dataEnd + 4 > buffer.length) return null

    const chunkData = buffer.subarray(dataStart, dataEnd)
    if (type === 'IHDR') {
      width = chunkData.readUInt32BE(0)
      height = chunkData.readUInt32BE(4)
      bitDepth = chunkData[8]
      colorType = chunkData[9]
      interlace = chunkData[12]
    } else if (type === 'PLTE') {
      palette = chunkData
    } else if (type === 'tRNS') {
      trns = chunkData
    } else if (type === 'IDAT') {
      idatChunks.push(chunkData)
    } else if (type === 'IEND') {
      break
    }

    offset = dataEnd + 4
  }

  if (!width || !height || bitDepth !== 8 || interlace !== 0 || !idatChunks.length) {
    return null
  }

  const channelsByColorType = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }
  const bpp = channelsByColorType[colorType]
  if (!bpp) return null

  const inflated = zlib.inflateSync(Buffer.concat(idatChunks))
  const stride = width * bpp
  if (inflated.length < height * (stride + 1)) return null

  const raw = new Uint8Array(height * stride)
  for (let y = 0; y < height; y++) {
    const filter = inflated[y * (stride + 1)]
    const rowIn = y * (stride + 1) + 1
    const rowOut = y * stride
    for (let x = 0; x < stride; x++) {
      const byte = inflated[rowIn + x]
      const a = x >= bpp ? raw[rowOut + x - bpp] : 0
      const b = y > 0 ? raw[rowOut - stride + x] : 0
      const c = x >= bpp && y > 0 ? raw[rowOut - stride + x - bpp] : 0
      let recon
      switch (filter) {
        case 0:
          recon = byte
          break
        case 1:
          recon = (byte + a) & 0xff
          break
        case 2:
          recon = (byte + b) & 0xff
          break
        case 3:
          recon = (byte + ((a + b) >>> 1)) & 0xff
          break
        case 4:
          recon = (byte + paethPredictor(a, b, c)) & 0xff
          break
        default:
          return null
      }
      raw[rowOut + x] = recon
    }
  }

  if (colorType === 6) {
    return { width, height, data: raw }
  }

  const rgba = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const dst = i * 4
    if (colorType === 2) {
      const src = i * 3
      rgba[dst] = raw[src]
      rgba[dst + 1] = raw[src + 1]
      rgba[dst + 2] = raw[src + 2]
      rgba[dst + 3] = 255
    } else if (colorType === 0) {
      const gray = raw[i]
      rgba[dst] = gray
      rgba[dst + 1] = gray
      rgba[dst + 2] = gray
      rgba[dst + 3] = 255
    } else if (colorType === 4) {
      const src = i * 2
      const gray = raw[src]
      rgba[dst] = gray
      rgba[dst + 1] = gray
      rgba[dst + 2] = gray
      rgba[dst + 3] = raw[src + 1]
    } else if (colorType === 3 && palette) {
      const idx = raw[i]
      const pIdx = idx * 3
      rgba[dst] = palette[pIdx] ?? 0
      rgba[dst + 1] = palette[pIdx + 1] ?? 0
      rgba[dst + 2] = palette[pIdx + 2] ?? 0
      rgba[dst + 3] = trns && idx < trns.length ? trns[idx] : 255
    }
  }

  return { width, height, data: rgba }
}

/**
 * Encodes an RGBA pixel buffer (`Uint8Array` of length `width * height * 4`) to a valid PNG Buffer.
 */
export function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // color type RGBA
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const rowBytes = width * 4
  const scanlines = Buffer.alloc(height * (rowBytes + 1))
  for (let y = 0; y < height; y++) {
    const dst = y * (rowBytes + 1)
    scanlines[dst] = 0 // filter: None
    Buffer.from(rgba.buffer, rgba.byteOffset + y * rowBytes, rowBytes).copy(scanlines, dst + 1)
  }

  const compressed = zlib.deflateSync(scanlines)
  return Buffer.concat([PNG_SIGNATURE, makePngChunk('IHDR', ihdr), makePngChunk('IDAT', compressed), makePngChunk('IEND', Buffer.alloc(0))])
}

function blendWhite(channel, alpha) {
  return 255 + ((channel - 255) * alpha) / 255
}

/**
 * Perceptual YIQ color difference (Kotsarenko & Ramos 2010), matching pixelmatch's threshold scale.
 */
function colorDeltaYiq(img1, img2, idx) {
  let r1 = img1[idx]
  let g1 = img1[idx + 1]
  let b1 = img1[idx + 2]
  const a1 = img1[idx + 3]

  let r2 = img2[idx]
  let g2 = img2[idx + 1]
  let b2 = img2[idx + 2]
  const a2 = img2[idx + 3]

  if (a1 === a2 && r1 === r2 && g1 === g2 && b1 === b2) return 0

  if (a1 < 255) {
    r1 = blendWhite(r1, a1)
    g1 = blendWhite(g1, a1)
    b1 = blendWhite(b1, a1)
  }
  if (a2 < 255) {
    r2 = blendWhite(r2, a2)
    g2 = blendWhite(g2, a2)
    b2 = blendWhite(b2, a2)
  }

  const y = (r1 - r2) * 0.29889531 + (g1 - g2) * 0.58662247 + (b1 - b2) * 0.11448223
  const i = (r1 - r2) * 0.59597799 - (g1 - g2) * 0.2741761 - (b1 - b2) * 0.32180189
  const q = (r1 - r2) * 0.21147017 - (g1 - g2) * 0.52261711 + (b1 - b2) * 0.31114694

  return 0.5053 * y * y + 0.299 * i * i + 0.1957 * q * q
}

/**
 * Built-in zero-dependency PNG visual comparator used for non-Playwright helpers (Puppeteer,
 * WebDriver, Appium, CDPBrowser) and whenever `playwright-core` is unavailable.
 *
 * Returns `null` when images match within tolerance, or `{ diff, errorMessage }`.
 */
export function comparePngBuffers(actualBuf, expectedBuf, options = {}) {
  if (Buffer.isBuffer(actualBuf) && Buffer.isBuffer(expectedBuf) && actualBuf.equals(expectedBuf)) {
    return null
  }

  const actualImg = decodePng(actualBuf)
  const expectedImg = decodePng(expectedBuf)
  if (!actualImg || !expectedImg) {
    return compareBuffers(actualBuf, expectedBuf)
  }

  if (actualImg.width !== expectedImg.width || actualImg.height !== expectedImg.height) {
    return {
      errorMessage: `Expected an image ${expectedImg.width}px by ${expectedImg.height}px, received ${actualImg.width}px by ${actualImg.height}px.`,
    }
  }

  const { width, height } = actualImg
  const totalPixels = width * height
  const threshold = options.threshold ?? DEFAULT_THRESHOLD
  const maxDelta = MAX_YIQ_DELTA * threshold * threshold
  const diffRgba = new Uint8Array(totalPixels * 4)

  let diffPixels = 0
  for (let p = 0; p < totalPixels; p++) {
    const idx = p * 4
    const delta = colorDeltaYiq(actualImg.data, expectedImg.data, idx)
    if (delta > maxDelta) {
      diffPixels += 1
      diffRgba[idx] = 255
      diffRgba[idx + 1] = 0
      diffRgba[idx + 2] = 0
      diffRgba[idx + 3] = 255
    } else {
      // Muted grayscale background for matching pixels so red diffs stand out
      const luma = Math.round(expectedImg.data[idx] * 0.299 + expectedImg.data[idx + 1] * 0.587 + expectedImg.data[idx + 2] * 0.114)
      const faded = Math.round(255 - (255 - luma) * 0.25)
      diffRgba[idx] = faded
      diffRgba[idx + 1] = faded
      diffRgba[idx + 2] = faded
      diffRgba[idx + 3] = 255
    }
  }

  if (diffPixels === 0) return null

  const diffRatio = diffPixels / totalPixels
  if (options.maxDiffPixels !== undefined && diffPixels <= options.maxDiffPixels) return null
  if (options.maxDiffPixelRatio !== undefined && diffRatio <= options.maxDiffPixelRatio) return null

  return {
    diff: encodePng(width, height, diffRgba),
    errorMessage: `${diffPixels} pixels (ratio ${diffRatio.toFixed(2)} of all image pixels) are different.`,
  }
}

export function compareTextStrings(actual, expected) {
  const actualStr = Buffer.isBuffer(actual) ? actual.toString('utf8') : String(actual)
  const expectedStr = Buffer.isBuffer(expected) ? expected.toString('utf8') : String(expected)
  if (actualStr === expectedStr) return null

  const expectedLines = expectedStr.split(/\r?\n/)
  const actualLines = actualStr.split(/\r?\n/)
  const maxLen = Math.max(expectedLines.length, actualLines.length)
  const diffLines = []

  for (let i = 0; i < maxLen && diffLines.length < 40; i++) {
    const exp = expectedLines[i]
    const act = actualLines[i]
    if (exp === act) continue
    if (exp !== undefined) diffLines.push(`- ${exp}`)
    if (act !== undefined) diffLines.push(`+ ${act}`)
  }

  return {
    errorMessage: `Snapshot text does not match:\n${diffLines.join('\n')}`,
  }
}

export function compareBuffers(actual, expected) {
  const actualBuf = Buffer.isBuffer(actual) ? actual : Buffer.from(String(actual))
  const expectedBuf = Buffer.isBuffer(expected) ? expected : Buffer.from(String(expected))
  if (actualBuf.equals(expectedBuf)) return null

  return {
    errorMessage: `Expected ${expectedBuf.length} bytes, received ${actualBuf.length} bytes.`,
  }
}

export function buffersOrStringsDiffer(actual, expected) {
  const actualBuf = Buffer.isBuffer(actual) ? actual : Buffer.from(String(actual))
  const expectedBuf = Buffer.isBuffer(expected) ? expected : Buffer.from(String(expected))
  return !actualBuf.equals(expectedBuf)
}

/**
 * Compares actual vs expected data using Playwright's native comparator when requested and available,
 * falling back cleanly to the built-in PNG / text / binary comparators.
 */
export async function compareData(actual, expected, mimeType, options = {}, { preferPlaywright = true } = {}) {
  if (preferPlaywright) {
    const pwCore = await tryLoadPlaywrightCore()
    if (pwCore) {
      const comparator = pwCore.getComparator(mimeType)
      if (typeof comparator === 'function') {
        const res = comparator(actual, expected, options)
        if (!res) return null
        return {
          diff: typeof res.diff === 'function' ? res.diff() : res.diff,
          errorMessage: res.errorMessage,
        }
      }
    }
  }

  if (mimeType === 'image/png') {
    return comparePngBuffers(actual, expected, options)
  }
  if (mimeType.startsWith('text/')) {
    return compareTextStrings(actual, expected)
  }
  return compareBuffers(actual, expected)
}
