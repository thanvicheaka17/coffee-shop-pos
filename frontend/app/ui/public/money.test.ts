import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { formatMoney, parseMoney, roundTotal, toDecimal, toKhr } from './money.ts'

describe('money', () => {
  it('parses and prints without floating point', () => {
    assert.equal(parseMoney('0.1')! + parseMoney('0.2')!, 30n)
    assert.equal(toDecimal(5n), '0.05')
    assert.equal(toDecimal(parseMoney('999999999999.99')!), '999999999999.99')
    for (let invalid of ['', '-1', '1.234', '1,5', 'abc', '1e3']) {
      assert.equal(parseMoney(invalid), null)
    }
  })
  it('formats both currencies', () => {
    assert.equal(formatMoney('1234.50', 'USD'), '$1,234.50')
    assert.equal(formatMoney('10000.00', 'KHR'), '10,000៛')
    assert.equal(formatMoney('10000.50', 'KHR', 'code'), '10,000.50 KHR')
  })
  it('shows USD amounts in riel', () => {
    assert.equal(formatMoney(toKhr(parseMoney('11.75')!, 4000), 'KHR'), '47,000៛')
  })
  it('rounds only KHR totals', () => {
    let amount = parseMoney('10150')!
    assert.equal(roundTotal(amount, 'KHR', 'nearest_100'), parseMoney('10200'))
    assert.equal(roundTotal(amount, 'KHR', 'down_100'), parseMoney('10100'))
    assert.equal(roundTotal(parseMoney('10101')!, 'KHR', 'up_100'), parseMoney('10200'))
    assert.equal(roundTotal(amount, 'KHR', 'none'), amount)
    assert.equal(roundTotal(amount, 'USD', 'up_100'), amount)
  })
})
