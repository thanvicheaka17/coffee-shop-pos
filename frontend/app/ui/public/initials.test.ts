import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { initials } from './initials.ts'

describe('initials', () => {
  it('uses at most two words and keeps Khmer letters whole', () => {
    assert.equal(initials('Iced latte large'), 'IL')
    assert.equal(initials(' mocha '), 'M')
    assert.equal(initials('កាហ្វេ'), 'កា')
  })
})
