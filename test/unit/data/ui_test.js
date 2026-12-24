import { expect } from 'chai'
import Mocha from 'mocha'
import { Suite } from 'mocha'
import makeUI from '../../../lib/mocha/ui.js'
import addData from '../../../lib/data/context.js'
import DataTable from '../../../lib/data/table.js'
import Secret from '../../../lib/secret.js'

describe('ui', () => {
  let suite
  let context
  let dataTable

  beforeEach(() => {
    context = {}
    suite = new Suite('empty', null)
    makeUI(suite)
    suite.emit('pre-require', context, {}, new Mocha())
    addData(context)

    dataTable = new DataTable(['username', 'password'])
    dataTable.add(['jon', 'snow'])
    dataTable.xadd(['tyrion', 'lannister'])
    dataTable.add(['jaime', 'lannister'])
    dataTable.add(['Username', new Secret('theSecretPassword')])
  })

  describe('Data', () => {
    it('can add a tag to all scenarios', () => {
      const dataScenarioConfig = context.Data(dataTable).Scenario('scenario', () => {})

      dataScenarioConfig.tag('@user')

      dataScenarioConfig.scenarios.forEach(scenario => {
        expect(scenario.test.tags).to.include('@user')
      })
    })

    it('should contain tags of the title with letters of any language', () => {
      const { scenarios } = context.Data(dataTable).Scenario('scenario @größe @оплата', () => {})

      scenarios.forEach(scenario => expect(scenario.test.tags).to.eql(['@größe', '@оплата']))
    })

    it('can add a timeout to all scenarios', () => {
      const dataScenarioConfig = context.Data(dataTable).Scenario('scenario', () => {})

      dataScenarioConfig.timeout(3)

      dataScenarioConfig.scenarios.forEach(scenario => expect(3).to.equal(scenario.test._timeout))
    })

    it('can add retries to all scenarios', () => {
      const dataScenarioConfig = context.Data(dataTable).Scenario('scenario', () => {})

      dataScenarioConfig.retry(3)

      dataScenarioConfig.scenarios.forEach(scenario => expect(3).to.equal(scenario.test._retries))
    })

    it('can expect failure for all scenarios', () => {
      const dataScenarioConfig = context.Data(dataTable).Scenario('scenario', () => {})

      dataScenarioConfig.fails()

      dataScenarioConfig.scenarios.forEach(scenario => expect(scenario.test.throws).to.exist)
    })

    it('can expect a specific error for all scenarios', () => {
      const err = new Error()

      const dataScenarioConfig = context.Data(dataTable).Scenario('scenario', () => {})

      dataScenarioConfig.throws(err)

      dataScenarioConfig.scenarios.forEach(scenario => expect(err).to.equal(scenario.test.throws))
    })

    it('can configure a helper for all scenarios', () => {
      const helperName = 'myHelper'
      const helper = {}

      const dataScenarioConfig = context.Data(dataTable).Scenario('scenario', () => {})

      dataScenarioConfig.config(helperName, helper)

      dataScenarioConfig.scenarios.forEach(scenario => expect(helper).to.equal(scenario.test.config[helperName]))
    })

    it("should use JSON in each scenario's name if the object overrides toString()", () => {
      const data = [{ name: 'John Do', toString: () => 'test case title' }]
      const dataScenarioConfig = context.Data(data).Scenario('scenario', () => {})
      expect('scenario | {"name":"John Do"}').to.equal(dataScenarioConfig.scenarios[0].test.title)
    })

    it("should shows JSON.stringify() in each scenario's name if the toString() method isn't overridden", () => {
      const data = [{ name: 'John Do' }]
      const dataScenarioConfig = context.Data(data).Scenario('scenario', () => {})
      expect(`scenario | ${JSON.stringify(data[0])}`).to.equal(dataScenarioConfig.scenarios[0].test.title)
    })

    it('should shows secret value as *****', () => {
      const dataScenarioConfig = context.Data(dataTable).Scenario('scenario', () => {})
      expect('scenario | {"username":"Username","password":"*****"}').to.equal(dataScenarioConfig.scenarios[2].test.title)
    })

    it('accepts a DataTable coming from a duplicate module instance', () => {
      class ForeignDataTable {
        constructor(array) {
          this.array = array
          this.rows = []
        }

        add(array) {
          const data = {}
          this.array.forEach((key, i) => (data[key] = array[i]))
          this.rows.push({ skip: false, data })
        }
      }

      const foreign = new ForeignDataTable(['username', 'password'])
      foreign.add(['jon', 'snow'])
      foreign.add(['tyrion', 'lannister'])

      expect(foreign).to.not.be.instanceOf(DataTable)
      const dataScenarioConfig = context.Data(foreign).Scenario('scenario', () => {})
      expect(dataScenarioConfig.scenarios).to.have.lengthOf(2)
      expect(dataScenarioConfig.scenarios[0].test.title).to.equal('scenario | {"username":"jon","password":"snow"}')
    })
  })

  describe('secret data rows', () => {
    it("should not leak a secret data row's value into the title", () => {
      const dataScenarioConfig = context.Data([new Secret('theSecretPassword')]).Scenario('scenario', () => {})
      expect(dataScenarioConfig.scenarios[0].test.title).to.equal('scenario | *****')
    })

    it("should not leak a skipped secret object's value into the title", () => {
      const data = Secret.secret({ username: 'jon', password: 'theSecretPassword' }, 'password')
      context.xData([data]).Scenario('scenario')
      expect(suite.tests.at(-1).title).to.equal('scenario | {"username":"jon","password":"*****"}')
    })
  })
})
