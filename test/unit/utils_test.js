import { expect } from 'chai'
import os from 'os'
import path from 'path'
import { fileURLToPath } from 'url'
import sinon from 'sinon'
import * as utils from '../../lib/utils.js'
import store from '../../lib/store.js'
import playwright from 'playwright'
import { isWindows, resolveImportModulePath } from '../../lib/utils.js'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

describe('utils', () => {
  describe('#fileExists', () => {
    it('exists', () => expect(utils.fileExists(__filename)).to.be.true)
    it('not exists', () => expect(utils.fileExists('not_utils.js')).to.be.false)
    it('not exists if file used as directory', () => expect(utils.fileExists(`${__filename}/not_utils.js`)).to.be.false)
  })

  describe('#getParamNames', () => {
    it('fn#1', () => expect(utils.getParamNames((a, b) => {})).eql(['a', 'b']))
    it('fn#2', () => expect(utils.getParamNames((I, userPage) => {})).eql(['I', 'userPage']))
    it('should handle single-param arrow functions with omitted parens', () => expect(utils.getParamNames(I => {})).eql(['I']))
    it('should handle trailing comma', () => expect(utils.getParamNames((I, trailing, comma) => {})).eql(['I', 'trailing', 'comma']))
  })

  describe('#methodsOfObject', () => {
    it('should get methods', () => {
      expect(
        utils.methodsOfObject({
          a: 1,
          hello: () => {},
          world: () => {},
        }),
      ).eql(['hello', 'world'])
    })
  })

  describe('#ucfirst', () => {
    it('should capitalize first letter', () => {
      expect(utils.ucfirst('hello')).equal('Hello')
    })

    it('should handle the undefined', () => {
      expect(utils.ucfirst()).to.be.undefined
    })
  })

  describe('#appendBaseUrl', () => {
    it('should join base url and path with a single slash', () => {
      expect(utils.appendBaseUrl('http://localhost', '/login')).equal('http://localhost/login')
      expect(utils.appendBaseUrl('http://localhost', 'login')).equal('http://localhost/login')
      expect(utils.appendBaseUrl('http://localhost/', '/login')).equal('http://localhost/login')
      expect(utils.appendBaseUrl('http://localhost/', 'login')).equal('http://localhost/login')
    })

    it('should keep the path of the base url', () => {
      expect(utils.appendBaseUrl('http://localhost/app/', '/')).equal('http://localhost/app/')
      expect(utils.appendBaseUrl('http://localhost/app/', '/login')).equal('http://localhost/app/login')
      expect(utils.appendBaseUrl('http://localhost/app', '?q=1')).equal('http://localhost/app/?q=1')
    })

    it('should not touch absolute urls', () => {
      expect(utils.appendBaseUrl('http://localhost', 'https://example.com/a')).equal('https://example.com/a')
    })
  })

  describe('#decodeUrl', () => {
    it('should decode an encoded url', () => {
      expect(utils.decodeUrl('http://localhost/info?name=John%20Doe')).equal('http://localhost/info?name=John Doe')
    })

    it('should decode a url that is encoded more than once', () => {
      expect(utils.decodeUrl('http://localhost/a%2520b')).equal('http://localhost/a b')
    })

    it('should keep a percent sign that the url encodes', () => {
      expect(utils.decodeUrl('http://localhost/search?q=100%25')).equal('http://localhost/search?q=100%')
      expect(utils.decodeUrl('http://localhost/?discount=50%25off')).equal('http://localhost/?discount=50%off')
    })

    it('should leave a url with a malformed escape as it is', () => {
      expect(utils.decodeUrl('http://localhost/%zz')).equal('http://localhost/%zz')
    })
  })

  describe('#beautify', () => {
    it('should beautify JS code', () => {
      expect(utils.beautify('module.exports = function(a, b) { a++; b = a; if (a == b) { return 2 }};')).eql(`module.exports = function(a, b) {
  a++;
  b = a;
  if (a == b) {
    return 2
  }
};`)
    })
  })

  describe('#xpathLocator', () => {
    it('combines xpaths', () => {
      expect(utils.xpathLocator.combine(['//a', '//button'])).eql('//a | //button')
    })

    it('converts string to xpath literal', () => {
      expect(utils.xpathLocator.literal("can't find thing")).eql("concat('can',\"'\",'t find thing')")
    })

    it('converts numbers and booleans to xpath literal', () => {
      expect(utils.xpathLocator.literal(5)).eql("'5'")
      expect(utils.xpathLocator.literal(false)).eql("'false'")
    })
  })

  describe('#convertCssPropertiesToCamelCase', () => {
    it('converts color values to rgba', () => {
      expect(utils.convertCssPropertiesToCamelCase({ 'background-color': 'red', color: 'rgb(0,0,255)' })).eql({
        backgroundColor: 'rgba(255, 0, 0, 1)',
        color: 'rgba(0, 0, 255, 1)',
      })
    })

    it('converts transparent to the rgba value browsers report for it', () => {
      expect(utils.convertCssPropertiesToCamelCase({ 'background-color': 'transparent', color: 'Transparent' })).eql({
        backgroundColor: 'rgba(0, 0, 0, 0)',
        color: 'rgba(0, 0, 0, 0)',
      })
    })

    it('converts the values of the SVG and other color properties to rgba', () => {
      expect(utils.convertCssPropertiesToCamelCase({ fill: 'red', stroke: '#00f', 'accent-color': 'lime', stopColor: 'rgb(0,0,128)' })).eql({
        fill: 'rgba(255, 0, 0, 1)',
        stroke: 'rgba(0, 0, 255, 1)',
        accentColor: 'rgba(0, 255, 0, 1)',
        stopColor: 'rgba(0, 0, 128, 1)',
      })
    })
  })

  describe('#replaceValueDeep', () => {
    let target

    it('returns updated object', () => {
      target = {
        timeout: 1,
        helpers: {
          something: 2,
        },
      }

      expect(utils.replaceValueDeep(target.helpers, 'something', 1234)).eql({ something: 1234 })
      expect(target).eql({
        timeout: 1,
        helpers: {
          something: 1234,
        },
      })
    })

    it('do not replace unexisting value', () => {
      target = {
        timeout: 1,
        helpers: {
          something: 2,
        },
      }

      utils.replaceValueDeep(target, 'unexisting', 1234)
      expect(target).eql({
        timeout: 1,
        helpers: {
          something: 2,
        },
      })
    })

    it('replace simple value', () => {
      target = {
        timeout: 1,
        helpers: {
          something: 2,
        },
      }

      utils.replaceValueDeep(target, 'timeout', 1234)
      expect(target).eql({
        timeout: 1234,
        helpers: {
          something: 2,
        },
      })
    })

    it('replace simple falsy value', () => {
      target = {
        zeroValue: {
          timeout: 0,
        },
        falseValue: {
          timeout: false,
        },
        undefinedValue: {
          timeout: undefined,
        },
        emptyStringValue: {
          timeout: '',
        },
        nullValue: {
          timeout: null,
        },
      }

      utils.replaceValueDeep(target, 'timeout', 1234)
      expect(target).eql({
        zeroValue: {
          timeout: 1234,
        },
        falseValue: {
          timeout: 1234,
        },
        undefinedValue: {
          timeout: 1234,
        },
        emptyStringValue: {
          timeout: 1234,
        },
        nullValue: {
          timeout: 1234,
        },
      })
    })

    it('replace value in array of objects', () => {
      target = {
        timeout: 1,
        something: [
          {
            a: 1,
            b: 2,
          },
          {
            a: 3,
          },
          123,
          0,
          [{ a: 1 }, 123],
        ],
      }

      utils.replaceValueDeep(target, 'a', 1234)
      expect(target).eql({
        timeout: 1,
        something: [
          {
            a: 1234,
            b: 2,
          },
          {
            a: 1234,
          },
          123,
          0,
          [{ a: 1234 }, 123],
        ],
      })
    })

    it('replace simple value deep in object', () => {
      target = {
        timeout: 1,
        helpers: {
          something: {
            otherthing: 2,
          },
        },
      }

      utils.replaceValueDeep(target, 'otherthing', 1234)
      expect(target).eql({
        timeout: 1,
        helpers: {
          something: {
            otherthing: 1234,
          },
        },
      })
    })

    it('replace object value', () => {
      target = {
        timeout: 1,
        helpers: {
          WebDriver: {
            timeouts: 0,
            url: 'someurl',
          },
          someHelper: {
            timeouts: 3,
          },
        },
      }

      utils.replaceValueDeep(target.helpers, 'WebDriver', { timeouts: 1234 })
      expect(target).eql({
        timeout: 1,
        helpers: {
          WebDriver: {
            timeouts: 1234,
            // url is not described in new object
          },
          someHelper: {
            timeouts: 3,
          },
        },
      })
    })
  })

  describe('#getNormalizedKeyAttributeValue', () => {
    it('should normalize key (alias) to key attribute value', () => {
      expect(utils.getNormalizedKeyAttributeValue('Arrow down')).equal('ArrowDown')
      expect(utils.getNormalizedKeyAttributeValue('RIGHT_ARROW')).equal('ArrowRight')
      expect(utils.getNormalizedKeyAttributeValue('leftarrow')).equal('ArrowLeft')
      expect(utils.getNormalizedKeyAttributeValue('Up arrow')).equal('ArrowUp')

      expect(utils.getNormalizedKeyAttributeValue('Left Alt')).equal('AltLeft')
      expect(utils.getNormalizedKeyAttributeValue('RIGHT_ALT')).equal('AltRight')
      expect(utils.getNormalizedKeyAttributeValue('alt')).equal('Alt')

      expect(utils.getNormalizedKeyAttributeValue('oPTION left')).equal('AltLeft')
      expect(utils.getNormalizedKeyAttributeValue('ALTGR')).equal('AltGraph')
      expect(utils.getNormalizedKeyAttributeValue('alt graph')).equal('AltGraph')

      expect(utils.getNormalizedKeyAttributeValue('Control Left')).equal('ControlLeft')
      expect(utils.getNormalizedKeyAttributeValue('RIGHT_CTRL')).equal('ControlRight')
      expect(utils.getNormalizedKeyAttributeValue('Ctrl')).equal('Control')

      expect(utils.getNormalizedKeyAttributeValue('Cmd')).equal('Meta')
      expect(utils.getNormalizedKeyAttributeValue('LeftCommand')).equal('MetaLeft')
      expect(utils.getNormalizedKeyAttributeValue('os right')).equal('MetaRight')
      expect(utils.getNormalizedKeyAttributeValue('SUPER')).equal('Meta')

      expect(utils.getNormalizedKeyAttributeValue('NumpadComma')).equal('Comma')
      expect(utils.getNormalizedKeyAttributeValue('Separator')).equal('Comma')

      expect(utils.getNormalizedKeyAttributeValue('Add')).equal('NumpadAdd')
      expect(utils.getNormalizedKeyAttributeValue('Decimal')).equal('NumpadDecimal')
      expect(utils.getNormalizedKeyAttributeValue('Divide')).equal('NumpadDivide')
      expect(utils.getNormalizedKeyAttributeValue('Multiply')).equal('NumpadMultiply')
      expect(utils.getNormalizedKeyAttributeValue('Subtract')).equal('NumpadSubtract')
    })

    it('should normalize modifier key based on operating system', () => {
      sinon.stub(os, 'platform').callsFake(() => {
        return 'notdarwin'
      })
      expect(utils.getNormalizedKeyAttributeValue('CmdOrCtrl')).to.equal('Control')
      expect(utils.getNormalizedKeyAttributeValue('COMMANDORCONTROL')).to.equal('Control')
      expect(utils.getNormalizedKeyAttributeValue('ControlOrCommand')).to.equal('Control')
      expect(utils.getNormalizedKeyAttributeValue('left ctrl or command')).to.equal('ControlLeft')
      os.platform.restore()

      sinon.stub(os, 'platform').callsFake(() => {
        return 'darwin'
      })
      expect(utils.getNormalizedKeyAttributeValue('CtrlOrCmd')).to.equal('Meta')
      expect(utils.getNormalizedKeyAttributeValue('CONTROLORCOMMAND')).to.equal('Meta')
      expect(utils.getNormalizedKeyAttributeValue('CommandOrControl')).to.equal('Meta')
      expect(utils.getNormalizedKeyAttributeValue('right command or ctrl')).to.equal('MetaRight')
      os.platform.restore()
    })
  })

  describe('#screenshotOutputFolder', () => {
    let _oldOutputDir
    let _oldCodeceptDir

    before(() => {
      _oldOutputDir = store.outputDir
      _oldCodeceptDir = store.codeceptDir

      store.outputDir = '/Users/someuser/workbase/project1/test_output'
      store.codeceptDir = '/Users/someuser/workbase/project1/tests/e2e'
    })

    after(() => {
      store.outputDir = _oldOutputDir
      store.codeceptDir = _oldCodeceptDir
    })

    it('returns the joined filename for filename only', () => {
      const _path = utils.screenshotOutputFolder('screenshot1.failed.png')
      expect(_path).eql('/Users/someuser/workbase/project1/test_output/screenshot1.failed.png'.replace(/\//g, path.sep))
    })

    it('returns the given filename for absolute one', () => {
      const _path = utils.screenshotOutputFolder('/Users/someuser/workbase/project1/test_output/screenshot1.failed.png'.replace(/\//g, path.sep))
      if (isWindows()) {
        expect(_path).eql(path.resolve(store.codeceptDir, '/Users/someuser/workbase/project1/test_output/screenshot1.failed.png'))
      } else {
        expect(_path).eql('/Users/someuser/workbase/project1/test_output/screenshot1.failed.png')
      }
    })
  })

  describe('#requireWithFallback', () => {
    it('returns the fallback package', () => {
      expect(utils.requireWithFallback('unexisting-package', 'playwright')).eql(playwright)
    })

    it('returns provide default require not found message', () => {
      expect(() => utils.requireWithFallback('unexisting-package', 'unexisting-package2')).to.throw(Error, 'Cannot find modules unexisting-package,unexisting-package2')
    })
  })

  describe('#importModule', () => {
    let osStub

    afterEach(() => {
      if (osStub) osStub.restore()
    })

    it('should import a module', async () => {
      const resolvedPath = utils.resolveImportModulePath(path.join(__dirname, '../../lib/output.js'))
      const module = await import(resolvedPath)
      expect(module.default).to.be.ok
    })

    it('should import a module on Windows simulation', async () => {
      // Mock Windows
      osStub = sinon.stub(os, 'platform').callsFake(() => 'win32')

      // Use an absolute path that exists
      const absolutePath = path.resolve(__dirname, '../../lib/output.js')

      const resolvedPath = utils.resolveImportModulePath(absolutePath)
      const module = await import(resolvedPath)
      expect(module.default).to.be.ok
    })
  })
})
