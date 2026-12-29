import { expect } from 'chai'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { mkdirp } from 'mkdirp'
import inquirer from 'inquirer'
import sinon from 'sinon'
import store from '../../../lib/store.js'
import { heal, prompt, test } from '../../../lib/command/generate.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

describe('generate:prompt command', () => {
  const tempDir = path.join(__dirname, '../../data/sandbox/prompts-test')

  beforeEach(() => {
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true })
    }
    mkdirp.sync(tempDir)
  })

  afterEach(() => {
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true })
    }
  })

  it('should create writeStep prompt file', async () => {
    await prompt('writeStep', tempDir)

    const promptFile = path.join(tempDir, 'prompts/writeStep.js')
    expect(fs.existsSync(promptFile)).to.be.true

    const content = fs.readFileSync(promptFile, 'utf8')
    expect(content).to.include('export default')
    expect(content).to.include('I am test engineer writing test in CodeceptJS')
  })

  it('should create healStep prompt file', async () => {
    await prompt('healStep', tempDir)

    const promptFile = path.join(tempDir, 'prompts/healStep.js')
    expect(fs.existsSync(promptFile)).to.be.true

    const content = fs.readFileSync(promptFile, 'utf8')
    expect(content).to.include('export default')
    expect(content).to.include('I want to heal a test that fails')
  })

  it('should create generatePageObject prompt file', async () => {
    await prompt('generatePageObject', tempDir)

    const promptFile = path.join(tempDir, 'prompts/generatePageObject.js')
    expect(fs.existsSync(promptFile)).to.be.true

    const content = fs.readFileSync(promptFile, 'utf8')
    expect(content).to.include('export default')
    expect(content).to.include('Page Object for a web application')
  })

  it('should not create file for invalid prompt name', async () => {
    await prompt('invalidPrompt', tempDir)

    const promptsDir = path.join(tempDir, 'prompts')
    expect(fs.existsSync(promptsDir)).to.be.false
  })

  it('should not create file when no prompt name provided', async () => {
    await prompt(null, tempDir)

    const promptsDir = path.join(tempDir, 'prompts')
    expect(fs.existsSync(promptsDir)).to.be.false
  })

  it('should create prompts directory if it does not exist', async () => {
    const promptsDir = path.join(tempDir, 'prompts')
    expect(fs.existsSync(promptsDir)).to.be.false

    await prompt('writeStep', tempDir)

    expect(fs.existsSync(promptsDir)).to.be.true
  })

  it('should not overwrite existing prompt file', async () => {
    const promptsDir = path.join(tempDir, 'prompts')
    mkdirp.sync(promptsDir)

    const promptFile = path.join(promptsDir, 'writeStep.js')
    const customContent = '// Custom prompt content'
    fs.writeFileSync(promptFile, customContent)

    await prompt('writeStep', tempDir)

    const content = fs.readFileSync(promptFile, 'utf8')
    expect(content).to.equal(customContent)
  })
})

describe('generate:test command', () => {
  let dir
  let codeceptDir
  let globalCodeceptDir

  beforeEach(() => {
    codeceptDir = store._codeceptDir
    globalCodeceptDir = global.codecept_dir
    dir = fs.mkdtempSync(path.join(__dirname, '../../data/sandbox/test-'))
  })

  afterEach(() => {
    sinon.restore()
    // The commands change these, and other tests use them
    store.codeceptDir = codeceptDir
    global.codecept_dir = globalCodeceptDir
    fs.rmSync(dir, { recursive: true, force: true })
  })

  const createTest = async (tests, feature) => {
    fs.writeFileSync(path.join(dir, 'codecept.conf.js'), `export const config = ${JSON.stringify({ tests })}\n`)
    sinon.stub(inquirer, 'prompt').callsFake(async ([, { default: filename }]) => ({ feature, filename: filename({ feature }) }))
    await test(dir)
    return fs.readdirSync(dir, { recursive: true }).map(file => file.replaceAll('\\', '/')).filter(file => /test/.test(file))
  }

  it('should replace all spaces in the default file name', async () => {
    expect(await createTest('./*_test.js', 'my user account')).to.eql(['my_user_account_test.js'])
  })

  it('should use the first pattern of several', async () => {
    expect(await createTest(['./api/**/*.test.js', './ui/**/*_test.js'], 'login')).to.eql(['api/login.test.js'])
  })

  it('should use the first item of a group in a pattern', async () => {
    expect(await createTest('./e2e/**/*_test.{ts,js}', 'login')).to.eql(['e2e/login_test.ts'])
  })

  it('should use the first item of a nested group', async () => {
    expect(await createTest('./e2e/*_test.{js,{ts,tsx}}', 'login')).to.eql(['e2e/login_test.js'])
  })

  it('should use the first item of a range', async () => {
    expect(await createTest('./suite{1..3}/*_test.js', 'login')).to.eql(['suite1/login_test.js'])
  })

  it('should create a test for a config without tests', async () => {
    expect(await createTest(undefined, 'login')).to.eql(['login_test.js'])
  })
})

describe('generate:heal command', () => {
  let dir

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(__dirname, '../../data/sandbox/heal-'))
  })

  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  for (const extension of ['js', 'ts']) {
    it(`should create recipes for a project with codecept.conf.${extension}`, async () => {
      fs.writeFileSync(path.join(dir, `codecept.conf.${extension}`), '')
      await heal(dir)
      expect(fs.readdirSync(dir)).to.have.members([`codecept.conf.${extension}`, `heal.${extension}`])
    })
  }
})
