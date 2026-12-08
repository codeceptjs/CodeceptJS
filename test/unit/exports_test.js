import assert from 'assert'
import fs from 'fs'
import { fileURLToPath } from 'url'

describe('package exports', () => {
  it('should resolve modules in lib with and without extension', () => {
    const withExtension = fileURLToPath(import.meta.resolve('codeceptjs/lib/command/utils.js'))
    const withoutExtension = fileURLToPath(import.meta.resolve('codeceptjs/lib/command/utils'))

    assert.equal(withExtension, withoutExtension)
    assert.ok(fs.existsSync(withExtension))
  })

  it('should export package.json', () => {
    const file = fileURLToPath(import.meta.resolve('codeceptjs/package.json'))

    assert.equal(JSON.parse(fs.readFileSync(file, 'utf8')).name, 'codeceptjs')
  })
})
