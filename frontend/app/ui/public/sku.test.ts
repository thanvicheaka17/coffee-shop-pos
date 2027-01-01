import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { toSku } from './sku.ts'

describe('toSku', () => {
  it('makes a SKU from a name', () => {
    assert.equal(toSku('  Iced Latte (Large) '), 'iced-latte-large')
    assert.equal(toSku("Crème brûlée & Dara's 100%"), 'creme-brulee-daras-100')
    assert.equal(toSku('កាហ្វេ'), '')
    assert.equal(toSku('a'.repeat(200)).length, 94)
  })
})
