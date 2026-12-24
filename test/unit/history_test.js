import { expect } from 'chai'
import fs from 'fs'
import os from 'os'
import path from 'path'
import history from '../../lib/history.js'
import store from '../../lib/store.js'

describe('history', () => {
  let outputDir
  let globalOutputDir
  let dir

  beforeEach(() => {
    outputDir = store._outputDir
    globalOutputDir = global.output_dir
    delete global.output_dir
    history.commands = []
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'history-'))
  })

  afterEach(() => {
    store.outputDir = outputDir
    if (globalOutputDir) global.output_dir = globalOutputDir
    history.commands = []
    fs.rmSync(dir, { recursive: true, force: true })
  })

  it('should use an output directory that is set after the module is loaded', () => {
    store.outputDir = dir
    history.push('I.click("Login")')
    history.push('I.see("Welcome")')
    history.save()

    expect(fs.readFileSync(path.join(dir, 'cli-history'), 'utf8')).to.include('I.click("Login")\nI.see("Welcome")')
    expect(history.load()).to.eql(['see("Welcome")', 'click("Login")'])
  })

  it('should create the output directory if it does not exist', () => {
    store.outputDir = path.join(dir, 'new', 'output')
    history.push('I.click("Login")')
    history.save()

    expect(history.load()).to.eql(['click("Login")'])
  })

  it('should not fail if the commands can not be saved', () => {
    fs.writeFileSync(path.join(dir, 'file'), '')
    store.outputDir = path.join(dir, 'file')
    history.push('I.click("Login")')

    expect(() => history.save()).to.not.throw()
  })

  it('should do nothing without an output directory', () => {
    store.outputDir = null
    history.push('I.click("Login")')
    history.save()
    expect(history.load()).to.equal(undefined)
  })
})
