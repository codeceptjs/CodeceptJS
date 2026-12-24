import * as chai from 'chai'
chai.should()
import assert from 'assert'
import fs from 'fs'
import os from 'os'
import path from 'path'
import { exec } from 'child_process'
import { fileURLToPath } from 'url'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

const runner = path.join(__dirname, '/../../bin/codecept.js')
const codecept_dir = path.join(__dirname, '/../data/sandbox')
const codecept_run = `node ${runner} run`
const config_run_config = config => `${codecept_run} --config ${codecept_dir}/${config}`

describe('BDD Gherkin', () => {
  before(() => {
    process.chdir(codecept_dir)
  })

  it('should run feature files', done => {
    const child = exec(config_run_config('codecept.bdd.js') + ' --steps --grep "Checkout process"', { timeout: 10000 }, (err, stdout, stderr) => {
      console.log('=== ACTUAL OUTPUT ===')
      console.log(stdout)
      console.log('=== STDERR ===')
      console.log(stderr)
      console.log('=== ERROR ===')
      console.log(err)
      console.log('=== END ===')
      stdout.should.include('Checkout process') // feature
      stdout.should.include('-- before checkout --')
      stdout.should.include('-- after checkout --')
      // stdout.should.include('In order to buy products'); // test name
      stdout.should.include('Given I have product with $600 price')
      stdout.should.include('And I have product with $1000 price')
      stdout.should.include('Then I should see that total number of products is 2')
      stdout.should.include('And my order amount is $1600')
      stdout.should.not.include('I add item 600') // 'Given' actor's non-gherkin step check
      stdout.should.not.include('I see sum 1600') // 'And' actor's non-gherkin step check
      done()
    })

    child.on('timeout', () => {
      console.error('Test timed out')
      child.kill()
      done(new Error('Test timed out'))
    })
  })

  it('should print substeps in debug mode', done => {
    exec(config_run_config('codecept.bdd.js') + ' --debug --grep "Checkout process"', (err, stdout, stderr) => {
      stdout.should.include('Checkout process') // feature
      // stdout.should.include('In order to buy products'); // test name
      stdout.should.include('Given I have product with $600 price')
      stdout.should.include('I add item 600')
      stdout.should.include('And I have product with $1000 price')
      stdout.should.include('I add item 1000')
      stdout.should.include('Then I should see that total number of products is 2')
      stdout.should.include('I see num 2')
      stdout.should.include('And my order amount is $1600')
      stdout.should.include('I see sum 1600')
      assert(!err)
      done()
    })
  })

  it('should print events in nodejs debug mode', done => {
    exec(`DEBUG=codeceptjs:* ${config_run_config('codecept.bdd.js')} --grep "Checkout products" --debug`, (err, stdout, stderr) => {
      stderr.should.include('Emitted | step.start (I add product "Harry Potter", 5)')
      stdout.should.include('name            | category        | price')
      stdout.should.include('Harry Potter    | Books           | 5')
      stdout.should.include('iPhone 5        | Smartphones     | 1200 ')
      stdout.should.include('Nuclear Bomb    | Weapons         | 100000')
      assert(!err)
      done()
    })
  })

  it('should obfuscate secret substeps in debug mode', done => {
    exec(config_run_config('codecept.bdd.js') + ' --debug --grep "Secrets"', (err, stdout, stderr) => {
      stdout.should.include('Given I login') // feature
      stdout.should.not.include('password')
      assert(!err)
      done()
    })
  })

  it('should run feature with examples files', done => {
    exec(config_run_config('codecept.bdd.js') + ' --steps --grep "Checkout examples"', (err, stdout, stderr) => {
      stdout.should.include(' order discount {"price":"10","total":"10.0"}')
      stdout.should.include(' Given I have product with price 10$ in my cart')

      stdout.should.include(' order discount {"price":"20","total":"20.0"}')
      stdout.should.include(' Given I have product with price 20$ in my cart')

      stdout.should.include(' order discount {"price":"21","total":"18.9"}')
      stdout.should.include(' Given I have product with price 21$ in my cart')

      stdout.should.include(' order discount {"price":"30","total":"27.0"}')
      stdout.should.include(' Given I have product with price 30$ in my cart')

      stdout.should.include(' order discount {"price":"50","total":"45.0"}')
      stdout.should.include(' Given I have product with price 50$ in my cart')
      assert(!err)
      done()
    })
  })

  it('should run feature with table and examples files', done => {
    exec(config_run_config('codecept.bdd.js') + ' --steps --grep "Include Examples in dataTtable placeholder"', (err, stdout, stderr) => {
      stdout.should.include('name            | Nuclear Bomb ')
      stdout.should.include('price           | 20 ')
      stdout.should.include('name            | iPhone 5 ')
      stdout.should.include('price           | 10 ')
      assert(!err)
      done()
    })
  })

  it('should show data from examples in test title', done => {
    exec(config_run_config('codecept.bdd.js') + ' --steps --grep "Include Examples in dataTtable placeholder"', (err, stdout, stderr) => {
      stdout.should.include('order a product with discount - iPhone 5 - 10  @IncludeExamplesIndataTtable')
      stdout.should.include('name            | Nuclear Bomb ')
      stdout.should.include('price           | 20 ')
      stdout.should.include('name            | iPhone 5 ')
      stdout.should.include('price           | 10 ')
      assert(!err)
      done()
    })
  })

  it('should run feature with tables', done => {
    exec(config_run_config('codecept.bdd.js') + ' --steps --grep "Checkout products"', (err, stdout, stderr) => {
      stdout.should.include('Given I have products in my cart')
      stdout.should.include('name')
      stdout.should.include('Harry Potter')
      stdout.should.include('Smartphones')
      stdout.should.include('100000')
      stdout.should.include('Then my order amount is $101205')
      assert(!err)
      done()
    })
  })

  it('should run feature with tables contain long text', done => {
    exec(config_run_config('codecept.bdd.js') + ' --steps --grep "Checkout products"', (err, stdout, stderr) => {
      stdout.should.include('Given I have products in my cart')
      stdout.should.include('name')
      stdout.should.include('Harry Potter and the deathly hallows')
      assert(!err)
      done()
    })
  })

  it('should run feature with long strings', done => {
    exec(config_run_config('codecept.bdd.js') + ' --steps --grep "Checkout string"', (err, stdout, stderr) => {
      stdout.should.include('Given I have product described as')
      stdout.should.include('The goal of the product description is to provide the customer with enough information to compel them to want to buy the product immediately.')
      stdout.should.include('Then my order amount is $582')
      assert(!err)
      done()
    })
  })

  it('should run feature by file name', done => {
    exec(config_run_config('codecept.bdd.js') + ' --steps features/tables.feature', (err, stdout, stderr) => {
      stdout.should.include('Checkout product')
      stdout.should.include('checkout 3 products')
      stdout.should.not.include('Checkout string')
      stdout.should.not.include('describe product')
      stdout.should.not.include('Checkout process')
      stdout.should.not.include('Checkout examples process')
      assert(!err)
      done()
    })
  })

  it('should run feature by scenario name', done => {
    exec(config_run_config('codecept.bdd.js') + ' --grep "checkout 3 products" --steps', (err, stdout, stderr) => {
      stdout.should.include('Checkout product')
      stdout.should.include('checkout 3 products')
      stdout.should.not.include('Checkout string')
      stdout.should.not.include('describe product')
      stdout.should.not.include('Checkout process')
      stdout.should.not.include('Checkout examples process')
      assert(!err)
      done()
    })
  })

  it('should run feature by tag name', done => {
    exec(config_run_config('codecept.bdd.js') + ' --grep "@important" --steps', (err, stdout, stderr) => {
      stdout.should.include('I have product with $600 price in my cart')
      stdout.should.not.include('Checkout string')
      stdout.should.not.include('describe product')
      stdout.should.not.include('Checkout table')
      stdout.should.not.include('Checkout examples process')
      assert(!err)
      done()
    })
  })

  it('should run scenario by tag name', done => {
    exec(config_run_config('codecept.bdd.js') + ' --grep "@very" --steps', (err, stdout, stderr) => {
      stdout.should.include('I have product with $600 price in my cart')
      stdout.should.not.include('Checkout string')
      stdout.should.not.include('describe product')
      stdout.should.not.include('Checkout table')
      stdout.should.not.include('Checkout examples process')
      assert(!err)
      done()
    })
  })

  it('should run scenario outline by tag', done => {
    exec(config_run_config('codecept.bdd.js') + ' --grep "@user" --steps', (err, stdout, stderr) => {
      stdout.should.not.include('0 passed')
      stdout.should.include('I have product with price 10$')
      assert(!err)
      done()
    })
  })

  it('should run scenario and scenario outline by tags', done => {
    exec(config_run_config('codecept.bdd.js') + ' --grep "@user|@very" --steps', (err, stdout, stderr) => {
      stdout.should.not.include('0 passed')
      stdout.should.include('I have product with price 10$')
      stdout.should.include('I have product with $600 price in my cart')
      stdout.should.include('6 passed')
      assert(!err)
      done()
    })
  })

  it('should run scenario and scenario outline by tags', done => {
    exec(config_run_config('codecept.bdd.js') + ' --grep "@user|@very" --steps', (err, stdout, stderr) => {
      stdout.should.not.include('0 passed')
      stdout.should.include('I have product with price 10$')
      stdout.should.include('I have product with $600 price in my cart')
      stdout.should.include('6 passed')
      assert(!err)
      done()
    })
  })

  it('should run not get stuck on failing step', done => {
    exec(config_run_config('codecept.bdd.js') + ' --grep "@fail" --steps', (err, stdout, stderr) => {
      // stdout.should.include('Given I make a request (and it fails)');
      // stdout.should.not.include('Then my test execution gets stuck');
      // There are 2 scenarios with @fail tag (fail.feature and masking.feature)
      stdout.should.include('2 failed')
      stdout.should.include('[Wrapped Error]')
      assert(err)
      done()
    })
  })

  it('should show all available steps', done => {
    exec(`node ${runner} gherkin:steps --config ${codecept_dir}/codecept.bdd.js`, (err, stdout, stderr) => {
      stdout.should.include('Gherkin')
      stdout.should.include('/I have product with \\$(\\d+) price/')
      stdout.should.include('step_definitions/my_steps.js:3:1')
      stdout.should.include('step_definitions/my_steps.js:3:1')
      stdout.should.include('I should see that total number of products is {int}')
      stdout.should.include('I should see overall price is "{float}" $')
      assert(!err)
      done()
    })
  })

  it('should generate snippets for missing steps', done => {
    exec(`node ${runner} gherkin:snippets --dry-run --config ${codecept_dir}/codecept.dummy.bdd.js`, (err, stdout, stderr) => {
      stdout.should.include(`Given('I open a browser on a site', () => {
  // From "support/dummy.feature" {"line":4,"column":5}
  throw new Error('Not implemented yet');
});

When('I click login button at {float}', () => {
  // From "support/dummy.feature" {"line":5,"column":5}
  throw new Error('Not implemented yet');
});

When('I enter username {string} and password {string}', () => {
  // From "support/dummy.feature" {"line":6,"column":5}
  throw new Error('Not implemented yet');
});

When('I submit {int} form', () => {
  // From "support/dummy.feature" {"line":7,"column":5}
  throw new Error('Not implemented yet');
});

Then('I should log in', () => {
  // From "support/dummy.feature" {"line":8,"column":5}
  throw new Error('Not implemented yet');
});

When(/^I define a step with an opening paren \\( only$/, () => {
  // From "support/dummy.feature" {"line":9,"column":5}
  throw new Error('Not implemented yet');
});

When(/^I define a step with a closing paren \\) only$/, () => {
  // From "support/dummy.feature" {"line":10,"column":5}
  throw new Error('Not implemented yet');
});

When(/^I define a step with a opening brace \\{ only$/, () => {
  // From "support/dummy.feature" {"line":11,"column":5}
  throw new Error('Not implemented yet');
});

When(/^I define a step with a closing brace \\} only$/, () => {
  // From "support/dummy.feature" {"line":12,"column":5}
  throw new Error('Not implemented yet');
});

When(/^I define a step with a slash http:\\/\\/example\\.com\\/foo$/, () => {
  // From "support/dummy.feature" {"line":13,"column":5}
  throw new Error('Not implemented yet');
});

When(/^I define a step with a \\( paren and an (\\d+) int$/, () => {
  // From "support/dummy.feature" {"line":14,"column":5}
  throw new Error('Not implemented yet');
});

When(/^I define a step with a \\( paren and a (\\d+\\.\\d+) float$/, () => {
  // From "support/dummy.feature" {"line":15,"column":5}
  throw new Error('Not implemented yet');
});

When(/^I define a step with a \\( paren and a "(.*?)" string$/, () => {
  // From "support/dummy.feature" {"line":16,"column":5}
  throw new Error('Not implemented yet');
});`)
      assert(!err)
      done()
    })
  })

  it('should generate snippets for a background, every keyword and steps with quotes', done => {
    exec(`node ${runner} gherkin:snippets --dry-run --config ${codecept_dir}/codecept.snippets.bdd.js`, (err, stdout, stderr) => {
      assert(!err, stdout)
      const snippets = stdout.match(/^.*, \(\) => \{$/gm)
      assert.deepEqual(snippets.sort(), [
        "Given('I am signed in as a customer', () => {",
        "Given('I have a coupon', () => {",
        "Given('un client', () => {",
        "Given('une étape sans mot-clé', () => {",
        "Then('I don\\'t see {string} discount', () => {",
        "Then('I see the total', () => {",
        "Then('I see {int} coupons in the cart', () => {",
        "Then('il ne voit pas de remise', () => {",
        "Then('il voit le total', () => {",
        "When('I open the cart', () => {",
        "When('il ouvre le panier', () => {",
      ])
      done()
    })
  })

  it('should not generate duplicated steps', done => {
    exec(`node ${runner} gherkin:snippets --dry-run --config ${codecept_dir}/codecept.duplicate.bdd.js`, (err, stdout, stderr) => {
      assert.equal(stdout.match(/I open a browser on a site/g).length, 1)
      assert(!err)
      done()
    })
  })

  it('emits event.test.before/after with the real scenario title and tags', done => {
    const captureFile = path.join(os.tmpdir(), `codeceptjs-capture-${process.pid}-${Date.now()}.json`)
    const cmd = `${config_run_config('codecept.bdd.events.js')} --grep "@important"`
    exec(cmd, { env: { ...process.env, CAPTURE_OUTPUT: captureFile } }, (err, stdout, stderr) => {
      try {
        assert(!err, `runner failed: ${stderr || stdout}`)
        const captured = JSON.parse(fs.readFileSync(captureFile, 'utf8'))

        const beforeEvents = captured.filter(e => e.phase === 'test.before')
        const afterEvents = captured.filter(e => e.phase === 'test.after')

        beforeEvents.length.should.be.greaterThan(0)
        afterEvents.length.should.be.greaterThan(0)

        for (const entry of [...beforeEvents, ...afterEvents]) {
          entry.title.should.not.equal('...')
          entry.title.should.include('checkout')
          entry.tags.should.include('@important')
          entry.tags.should.include('@very')
        }
        done()
      } catch (assertErr) {
        done(assertErr)
      } finally {
        try { fs.unlinkSync(captureFile) } catch {}
      }
    })
  })

  describe('failing Background with --grep', () => {
    const runBackground = (mode, args, callback) => {
      const captureFile = path.join(os.tmpdir(), `codeceptjs-background-${process.pid}-${Date.now()}.json`)
      const cmd = `${config_run_config('codecept.bdd.background-failure.js')} ${args}`
      exec(cmd, { env: { ...process.env, BACKGROUND_MODE: mode, CAPTURE_OUTPUT: captureFile } }, (err, stdout, stderr) => {
        try {
          const captured = JSON.parse(fs.readFileSync(captureFile, 'utf8'))
          const titles = name => captured.filter(e => e.event === name).map(e => e.title)
          callback(null, { err, stdout, failed: titles('failed'), skipped: titles('skipped'), passed: titles('passed') })
        } catch (error) {
          callback(error)
        } finally {
          try { fs.unlinkSync(captureFile) } catch {}
        }
      })
    }

    it('keeps failed and skipped events for selected scenarios', done => {
      runBackground('fail', '--grep "pick"', (error, result) => {
        if (error) return done(error)
        result.failed.should.include('pick A')
        result.failed.should.include('pick B')
        result.skipped.should.eql(['pick B'])
        done()
      })
    })

    it('does not fail or skip a scenario excluded by --grep', done => {
      runBackground('fail', '--grep "pick"', (error, result) => {
        if (error) return done(error)
        result.failed.should.not.include('other C')
        result.skipped.should.not.include('other C')
        done()
      })
    })

    it('does not fail or skip a scenario excluded by --grep --invert', done => {
      runBackground('fail', '--grep "other" --invert', (error, result) => {
        if (error) return done(error)
        result.failed.should.not.include('other C')
        result.skipped.should.not.include('other C')
        result.skipped.should.eql(['pick B'])
        done()
      })
    })

    it('does not report a scenario excluded by --grep --invert as skipped when Background passes', done => {
      runBackground('pass', '--grep "other" --invert', (error, result) => {
        if (error) return done(error)
        result.passed.should.eql(['pick A', 'pick B'])
        result.failed.should.eql([])
        result.skipped.should.eql([])
        done()
      })
    })

    it('matches --grep against the full title when reporting skipped scenarios', done => {
      runBackground('fail', '--grep "Background failure.*pick"', (error, result) => {
        if (error) return done(error)
        result.failed.should.include('pick A')
        result.failed.should.not.include('other C')
        result.skipped.should.eql(['pick B'])
        done()
      })
    })
  })

  describe('mocha retries', () => {
    let failure
    let output

    before(done => {
      exec(config_run_config('codecept.bdd.mocha-retries.js'), (err, stdout) => {
        failure = err
        output = stdout
        done()
      })
    })

    it('retries a classic scenario', () => {
      output.should.include('[classic] attempt 3')
      output.should.include('classic scenario recovers on the third attempt')
    })

    it('retries a feature scenario and reruns its Background', () => {
      output.should.include('[single scenario] attempt 3, background run 3')
    })

    it('retries every example of a scenario outline', () => {
      output.should.include('[outline A] attempt 2, background run 5')
      output.should.include('[outline B] attempt 2, background run 7')
    })

    it('fails a feature scenario once the retries are used up', () => {
      output.should.include('[always failing] attempt 3, background run 10')
      output.should.not.include('[always failing] attempt 4')
      output.should.include('4 passed, 1 failed')
      assert.ok(failure)
    })
  })

  describe('i18n', () => {
    const codecept_dir = path.join(__dirname, '/../data/sandbox/i18n')
    const config_run_config = config => `${codecept_run} --config ${codecept_dir}/${config}`

    before(() => {
      process.chdir(codecept_dir)
    })
    it('should run feature files in DE', done => {
      exec(config_run_config('codecept.bdd.de.js') + ' --steps --grep "@i18n"', (err, stdout, stderr) => {
        stdout.should.include('On Angenommen: ich habe ein produkt mit einem preis von 10$ in meinem warenkorb')
        stdout.should.include('On Und: der rabatt für bestellungen über $20 beträgt 10 %')
        stdout.should.include('On Wenn: ich zur kasse gehe')
        stdout.should.include('On Dann: sollte ich den gesamtpreis von "10.0" $ sehen')
        stdout.should.include('On Angenommen: ich habe ein produkt mit einem preis von 10$ in meinem warenkorb')
        stdout.should.include('Ich add item 10')
        stdout.should.include('On Und: der rabatt für bestellungen über $20 beträgt 10 %')
        stdout.should.include('Ich have discount for price 20, 10')
        stdout.should.include('On Wenn: ich zur kasse gehe')
        stdout.should.include('Ich checkout')
        stdout.should.include('On Dann: sollte ich den gesamtpreis von "10.0" $ sehen')
        stdout.should.include('Ich see sum 10')
        assert(!err)
        done()
      })
    })

    it('should run feature files in NL', done => {
      exec(config_run_config('codecept.bdd.nl.js') + ' --steps --grep "@i18n"', (err, stdout, stderr) => {
        stdout.should.include('On Gegeven: ik heb een product met een prijs van 10$ in mijn winkelwagen')
        stdout.should.include('On En: de korting voor bestellingen van meer dan $20 is 10 %')
        stdout.should.include('On Wanneer: ik naar de kassa ga')
        stdout.should.include('On Dan: zou ik de totaalprijs van "10.0" $ moeten zien')
        stdout.should.include('On Gegeven: ik heb een product met een prijs van 10$ in mijn winkelwagen')
        stdout.should.include('Ik add item 10')
        stdout.should.include('On En: de korting voor bestellingen van meer dan $20 is 10 %')
        stdout.should.include('Ik have discount for price 20, 10')
        stdout.should.include('On Wanneer: ik naar de kassa ga')
        stdout.should.include('Ik checkout')
        stdout.should.include('On Dan: zou ik de totaalprijs van "10.0" $ moeten zien')
        stdout.should.include('Ik see sum 10')
        assert(!err)
        done()
      })
    })

    it('should run feature files in PT-BR', done => {
      exec(config_run_config('codecept.bdd.pt-br.js') + ' --steps --grep "@i18n"', (err, stdout, stderr) => {
        stdout.should.include('On Dado: que inicio meu teste')
        stdout.should.include('On Quando: faço algo')
        stdout.should.include('On Então: acontece alguma coisa')
        stdout.should.include('On Dado: que estou com o usuário "um"')
        stdout.should.include('On Quando: faço algo com o usuário')
        stdout.should.include('On Dado: que estou com o usuário "dois"')
        stdout.should.include('Cenário simples')
        stdout.should.include('Cenário com exemplos')
        stdout.should.match(/OK  \| 3 passed/)
        assert(!err)
        done()
      })
    })
  })
})
