import { expect } from 'chai'
import { getParams, getParamsToString } from '../../lib/parser.js'

class Obj {
  method1(locator, sec) {}

  method2(locator, value, sec) {}

  method3(locator, context) {}

  async method4(locator, context) {
    return false
  }

  method5({ locator, sec }) {}
}

class ModernObj {
  #count = 0

  countUp(step = 1) {
    this.#count += step
    return this.#count
  }

  remember(value) {
    this.value ??= value
    return this.value
  }
}
const fixturesDestructuredArgs = ['function namedFn({locator, sec}) {}', 'function * namedFn({locator, sec}) {}', '({locator, sec}) => {}', '({locator, sec}) => {}']
const fixturesAsync = [
  ['async function (locator, sec = 1) {}', 'locator, sec=1'],
  ['async function namedFn(locator, sec = 1) {}', 'locator, sec=1'],
  ['async (locator, sec = 1) => {}', 'locator, sec=1'],
  ['async ({ locator, sec }) => {}', 'locator, sec'],
  ['async locator => {}', 'locator'],
  ['async function (locator, sec) { return [locator].map(l => l) }', 'locator, sec'],
  ['async method(locator, sec) { return [locator].map(l => l) }', 'locator, sec'],
  ['async войти(locator, sec) { return [locator].map(l => l) }', 'locator, sec'],
]

describe('parser', () => {
  const obj = new Obj()

  describe('#getParamsToString', () => {
    it('should get params for normal function', () => {
      expect(getParamsToString(obj.method1)).to.eql('locator, sec')
    })

    it('should get params for async function', () => {
      expect(getParamsToString(obj.method4)).to.eql('locator, context')
    })

    fixturesAsync.forEach(([fn, params]) => {
      it(`should get params for async function | ${fn}`, () => {
        expect(getParamsToString(fn)).to.eql(params)
      })
    })

    fixturesDestructuredArgs.forEach(arg => {
      it(`should get params for anonymous function with destructured args | ${arg}`, () => {
        expect(getParams(arg)).to.eql(['locator', 'sec'])
      })
    })

    it('should get params for anonymous function with destructured args', () => {
      expect(getParams(({ locator, sec }, { first, second }) => {})).to.eql(['locator', 'sec', 'first', 'second'])
    })

    // prettier-ignore
    const fixturesDestructuredForms = [
      ['a renamed arg', ({ locator, sec: seconds }) => {}],
      ['a default value', ({ locator, sec = 1 }) => {}],
      ['a renamed arg with a default value', ({ locator, sec: seconds = 1 }) => {}],
      ['a nested pattern', ({ locator, sec: { value } }) => {}],
      ['a quoted name', ({ locator, 'sec': seconds }) => {}],
      ['a rest element', ({ locator, sec, ...rest }) => {}],
    ]

    fixturesDestructuredForms.forEach(([title, fn]) => {
      it(`should get property names for destructured args with ${title}`, () => {
        expect(getParams(fn)).to.eql(['locator', 'sec'])
      })
    })

    it('should get params for class method with destructured args', () => {
      expect(getParams(obj.method5)).to.eql(['locator', 'sec'])
    })

    // prettier-ignore
    const fixturesOneLineArrows = [
      ['destructured args and a condition', ({ locator, sec }) => { if (true) { return locator } }, ['locator', 'sec']],
      ['a single arg and a condition', locator => { if (true) { return locator } }, ['locator']],
      ['multiple args and a loop', (locator, sec) => { for (;;) { return locator || sec } }, ['locator', 'sec']],
      ['a nested arrow function', ({ locator, sec }) => { [locator].forEach((l) => { if (l) { return sec } }) }, ['locator', 'sec']],
    ]

    fixturesOneLineArrows.forEach(([title, fn, params]) => {
      it(`should get params for one-line arrow function with ${title}`, () => {
        expect(getParams(fn)).to.eql(params)
      })
    })

    it('should get params for methods with private fields and logical assignment', () => {
      const modern = new ModernObj()
      expect(getParamsToString(modern.countUp)).to.eql('step=1')
      expect(getParamsToString(modern.remember)).to.eql('value')
    })

    it('should get params for arrow function with logical assignment', () => {
      expect(
        getParams(({ I }) => {
          let value
          value ??= 'x'
          return I
        }),
      ).to.eql(['I'])
    })
  })
})
