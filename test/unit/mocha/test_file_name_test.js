import { expect } from 'chai'
import { createTest, testToFileName } from '../../../lib/mocha/test.js'

describe('testToFileName', () => {
  const fileName = title => testToFileName(createTest(title, () => {}))

  it('should keep braces in a title', () => {
    expect(fileName('{id} is replaced')).to.equal('{id}_is_replaced')
    expect(fileName('open the {name} page')).to.equal('open_the_{name}_page')
  })

  it('should leave out the data of a data-driven test', () => {
    expect(fileName('login | {"user":"davert"}')).to.equal('login')
    expect(fileName('open {name} | {"user":"davert"}')).to.equal('open_{name}')
  })
})
