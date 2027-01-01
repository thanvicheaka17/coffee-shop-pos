import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { priceProblem, toKhr } from './price.ts'

describe('priceProblem', () => {
  it('accepts amounts above 0', () => {
    for (let text of ['2', ' 2.5 ', '0.01']) assert.equal(priceProblem(text, 'USD', true), null)
    for (let text of ['10000', '7000.00']) assert.equal(priceProblem(text, 'KHR', true), null)
    assert.equal(priceProblem('', 'KHR', false), null)
  })
  it('explains what is wrong', () => {
    assert.match(priceProblem(' ', 'USD', true)!, /Enter the USD price/)
    for (let text of ['0', '0.00']) assert.match(priceProblem(text, 'USD', false)!, /more than 0/)
    for (let text of ['-1', '1,50', '2.505', 'abc', '$2', '1e3']) {
      assert.match(priceProblem(text, 'USD', true)!, /only digits/)
    }
    assert.match(priceProblem('2.50', 'KHR', true)!, /whole riel/)
  })
})

describe('toKhr', () => {
  it('uses the rate and rounds to 100 riel', () => {
    assert.equal(toKhr('1', 4000), '4000')
    assert.equal(toKhr('2.25', 4000), '9000')
    assert.equal(toKhr('2.25', 4110), '9200')
    assert.equal(toKhr('0.50', 4110), '2100')
    assert.equal(toKhr('0.01', 4000), '100')
    assert.equal(toKhr('0', 4000), '0')
    for (let text of ['', '2.', 'abc']) assert.equal(toKhr(text, 4000), '')
  })
})
