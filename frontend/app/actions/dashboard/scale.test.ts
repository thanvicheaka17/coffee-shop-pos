import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { axisTicks, readPeriod, shortAmount, sparkline } from './scale.ts'

describe('dashboard', () => {
  it('chooses round axis values above the highest value', () => {
    assert.deepEqual(axisTicks(13.75), [0, 5, 10, 15])
    assert.deepEqual(axisTicks(0.3), [0, 0.1, 0.2, 0.3])
    assert.deepEqual(axisTicks(100), [0, 20, 40, 60, 80, 100])
    assert.deepEqual(axisTicks(0), [0, 1])
    assert.equal(shortAmount(250_000, 'KHR'), '250K៛')
    assert.equal(shortAmount(2500, 'USD'), '$2,500')
  })
  it('reads the period and repairs unusable dates', () => {
    let read = (query: string) => {
      let { from, to } = readPeriod(new URLSearchParams(query), '2026-03-03')
      return `${from} ${to}`
    }
    assert.equal(read(''), '2026-03-03 2026-03-03')
    assert.equal(read('from=2026-03-01&to=2026-03-02'), '2026-03-01 2026-03-02')
    assert.equal(read('from=2026-03-02&to=2026-03-01'), '2026-03-01 2026-03-02')
    assert.equal(read('from=2026-02-31&to=x'), '2026-03-03 2026-03-03')
    assert.equal(read('from=2010-01-01'), '2024-03-03 2026-03-03')
    assert.equal(read('from=2027-01-01'), '2027-01-01 2027-01-01')
  })

  it('draws a small line that stays inside its card', () => {
    assert.equal(sparkline([0, 5, 10]), 'M0 38L50 20L100 2')
    assert.equal(sparkline([0, 0]), 'M0 38L100 38')
    assert.equal(sparkline([5]), null)
  })
})
