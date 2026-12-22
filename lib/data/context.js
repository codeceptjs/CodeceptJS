import { isGenerator } from '../utils.js'
import DataTable from './table.js'
import DataScenarioConfig from './dataScenarioConfig.js'
import { distinguishExamples } from './examples.js'

function register(context, data, title, opts, fn, mode) {
  if (typeof opts === 'function' && !fn) {
    fn = opts
    opts = {}
  }
  const values = data.map(row => row.data)
  const scenarios = []
  const scenario = mode === 'only' ? context.Scenario.only : context.Scenario
  const tests = data.map((row, index) => {
    const dataTitle = replaceTitle(title, row)
    const skip = row.skip || mode === 'skip'
    const config = skip ? context.xScenario(dataTitle) : scenario(dataTitle, { ...opts, data: values }, fn).inject({ current: row.data })
    if (!skip) scenarios.push(config)
    const test = config.test
    test.example = { index: index + 1, name: title }
    // Email addresses and other row values aren't scenario tags.
    test.tags = [...(title.match(/@[a-zA-Z0-9-_]+/g) || []), ...(test.parent.tags || [])]
    return test
  })
  distinguishExamples(tests)
  return new DataScenarioConfig(scenarios)
}

function registerHooks(data, registerHook, fn) {
  data.forEach((row, index) => {
    if (row.skip) return
    registerHook(args => {
      const test = args?.test
      if (!test?.inject || !Object.hasOwn(test.inject, 'current') || !Object.is(test.inject.current, row.data)) return
      // Equal primitive values and repeated object references still represent separate rows.
      if (test.example && test.example.index !== index + 1) return
      return fn({ ...args, current: row.data })
    })
  })
}

export default function (context) {
  context.Data = function (dataTable) {
    const data = detectDataType(dataTable)
    return {
      Scenario(title, opts, fn) {
        return register(context, data, title, opts, fn)
      },
      Before(fn) {
        registerHooks(data, context.Before, fn)
      },
      After(fn) {
        registerHooks(data, context.After, fn)
      },
      only: {
        Scenario(title, opts, fn) {
          return register(context, data, title, opts, fn, 'only')
        },
      },
    }
  }

  context.xData = function (dataTable) {
    const data = detectDataType(dataTable)
    return { Scenario: title => register(context, data, title, {}, undefined, 'skip') }
  }
}

function replaceTitle(title, dataRow) {
  if (dataRow.data === null || typeof dataRow.data !== 'object') {
    return `${title} | {${JSON.stringify(dataRow.data)}}`
  }

  if (typeof dataRow.data.getMasked === 'function') {
    return `${title} | ${dataRow.data.getMasked()}`
  }

  return `${title} | ${JSON.stringify(dataRow.data, maskSecret)}`
}

function maskSecret(key, value) {
  if (key === '_secret') return '*****'
  return typeof value?.getMasked === 'function' ? value.getMasked() : value
}

function isTableDataRow(row) {
  const has = Object.prototype.hasOwnProperty
  return row != null && has.call(row, 'data') && has.call(row, 'skip')
}

function isDataTable(dataTable) {
  if (dataTable instanceof DataTable) return true
  return Boolean(dataTable) && Array.isArray(dataTable.array) && Array.isArray(dataTable.rows) && typeof dataTable.add === 'function'
}

function detectDataType(dataTable) {
  if (isDataTable(dataTable)) {
    return dataTable.rows
  }

  if (isGenerator(dataTable)) {
    const data = []
    for (const dataRow of dataTable()) {
      data.push({
        data: dataRow,
      })
    }
    return data
  }
  if (typeof dataTable === 'function') {
    return dataTable()
  }
  if (Array.isArray(dataTable)) {
    return dataTable.map(item => {
      if (isTableDataRow(item)) {
        return item
      }
      return {
        data: item,
        skip: false,
      }
    })
  }

  throw new Error('Invalid data type. Data accepts either: DataTable || generator || Array || function')
}
