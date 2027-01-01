import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import { pageNumbers } from './pages.ts'

describe('pageNumbers', () => {
  it('shows every page of a short list and shortens a long one', () => {
    let show = (page: number, pages: number) =>
      pageNumbers(page, pages)
        .map((number) => number ?? '-')
        .join(' ')
    assert.equal(show(1, 1), '1')
    assert.equal(show(3, 7), '1 2 3 4 5 6 7')
    assert.equal(show(4, 20), '1 2 3 4 5 - 20')
    assert.equal(show(5, 20), '1 - 4 5 6 - 20')
    assert.equal(show(17, 20), '1 - 16 17 18 19 20')
    assert.equal(show(20, 20), '1 - 16 17 18 19 20')
  })
})
