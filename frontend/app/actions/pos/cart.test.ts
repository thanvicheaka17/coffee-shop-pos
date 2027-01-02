import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import type { Modifier, Product, ProductModifierGroup, Variant } from '../../api/types.ts'
import {
  addLine,
  buildOrder,
  checkSelection,
  defaultLine,
  refreshLine,
  setQuantity,
  summarize,
  unitPrice,
  type CartLine,
} from './public/cart.ts'

const product = {
  id: 'latte',
  name: 'Latte',
  prices: [
    { currency: 'USD', price: '2.50' },
    { currency: 'KHR', price: '10000.00' },
  ],
} as Product
const large = { id: 'large', name: 'Large', prices: [{ currency: 'USD', price: '3.10' }] } as Variant
const shot = {
  id: 'shot',
  name: 'Shot',
  additional_price_usd: '0.50',
  additional_price_khr: '2000.00',
} as Modifier
const line = (changes: Partial<CartLine> = {}): CartLine => ({
  key: 'a',
  product,
  variant: null,
  modifiers: [],
  quantity: 1,
  notes: '',
  ...changes,
})
const group = (changes: Partial<ProductModifierGroup>) =>
  ({
    name: 'Extras',
    selection_type: 'multiple',
    min_selection: 0,
    max_selection: null,
    is_required: false,
    modifiers: [shot, { ...shot, id: 'syrup' }, { ...shot, id: 'cream' }],
    ...changes,
  }) as ProductModifierGroup

describe('cart', () => {
  it('prices variants with modifiers and never falls back to the product price', () => {
    let item = line({ variant: large, modifiers: [shot] })
    assert.equal(unitPrice(item, 'USD'), 360n)
    assert.equal(unitPrice(item, 'KHR'), null)
    assert.match(summarize([item], 'KHR', '', 'none').error!, /no KHR price/)
  })
  it('merges equal items but keeps items with notes apart', () => {
    let lines = addLine([line()], line({ key: 'b' }))
    assert.deepEqual([lines.length, lines[0].quantity], [1, 2])
    assert.equal(addLine(lines, line({ key: 'c', notes: 'No ice' })).length, 2)
    assert.equal(addLine(lines, line({ key: 'c', variant: large })).length, 2)
  })
  it('adds a product with its defaults', () => {
    let free = (name: string) =>
      ({ id: name, name, additional_price_usd: '0', additional_price_khr: '0' }) as Modifier
    let sugar = group({
      selection_type: 'single',
      is_required: true,
      min_selection: 1,
      modifiers: [shot, free('Less sugar'), free('No sugar'), free('Normal sugar')],
    })
    let options = { product, variants: [large], groups: [sugar, group({})] }
    let added = defaultLine(options, 'USD')
    assert.equal(added.variant, null)
    assert.deepEqual(added.modifiers.map(({ name }) => name), ['Normal sugar'])
    assert.equal(checkSelection(options.groups, new Set(added.modifiers.map(({ id }) => id))), null)

    // Without its own price, the cheapest variant that has one is used.
    let cheap = { ...large, id: 'small', prices: [{ currency: 'USD', price: '2.00' }] } as Variant
    let bare = { product: { ...product, prices: [] }, variants: [large, cheap], groups: [] }
    assert.equal(defaultLine(bare, 'USD').variant?.id, 'small')
    assert.equal(unitPrice(defaultLine(bare, 'KHR'), 'KHR'), null)
  })
  it('rejects invalid quantities', () => {
    for (let quantity of [0, -1, 1.5, NaN, 10_001]) {
      assert.equal(setQuantity([line()], 'a', quantity)[0].quantity, 1)
    }
  })
  it('validates discounts and calculates totals', () => {
    let lines = [line({ quantity: 2 })]
    assert.equal(summarize(lines, 'USD', '1.25', 'none').total, 375n)
    assert.equal(summarize(lines, 'USD', '5', 'none').error, null)
    assert.match(summarize(lines, 'USD', '5.01', 'none').error!, /more than the subtotal/)
    assert.match(summarize(lines, 'USD', '-1', 'none').error!, /must be an amount/)
    assert.equal(summarize(lines, 'KHR', '50', 'down_100').total, 1_990_000n)
    assert.match(summarize([], 'USD', '', 'none').error!, /empty/)
  })
  it('checks required groups and selection limits', () => {
    assert.match(checkSelection([group({ is_required: true, min_selection: 1 })], new Set())!, /Choose an/)
    assert.equal(checkSelection([group({ min_selection: 2 })], new Set()), null)
    assert.match(checkSelection([group({ min_selection: 2 })], new Set(['shot']))!, /at least 2/)
    let two = new Set(['shot', 'syrup'])
    assert.match(checkSelection([group({ max_selection: 1 })], two)!, /at most 1/)
    assert.match(checkSelection([group({ selection_type: 'single' })], two)!, /at most 1/)
    assert.equal(checkSelection([group({ max_selection: 2 })], two), null)
  })
  it('refreshes prices and flags removed choices', () => {
    let cheaper = { ...product, prices: [{ currency: 'USD', price: '2.00' }] } as Product
    let options = { product: cheaper, variants: [], groups: [] }
    assert.equal(unitPrice(refreshLine(line(), options), 'USD'), 200n)
    assert.equal(refreshLine(line(), { ...options, variants: [large] }).hasOptions, true)
    assert.ok(refreshLine(line({ variant: large }), options).problem)
    assert.ok(refreshLine(line({ modifiers: [shot] }), options).problem)
    assert.ok(refreshLine(line(), null).problem)
    // With options turned off, extras are dropped. A size cannot be.
    let off = { ...options, optionsOff: true }
    let plain = refreshLine(line({ modifiers: [shot] }), off)
    assert.deepEqual([plain.problem, plain.modifiers], [undefined, []])
    assert.ok(refreshLine(line({ variant: large }), off).problem)
  })
  it('sends ids and never prices', () => {
    let order = buildOrder({
      lines: [line({ variant: large, modifiers: [shot], notes: ' hot ' })],
      customer: { type: 'named', name: ' Dara ' },
      orderType: 'dine_in',
      currency: 'USD',
      discount: 50n,
      notes: '',
    })
    assert.deepEqual(order, {
      customer_type: 'named',
      customer_name: 'Dara',
      order_type: 'dine_in',
      currency: 'USD',
      items: [
        {
          product_id: 'latte',
          variant_id: 'large',
          quantity: 1,
          modifier_ids: ['shot'],
          notes: 'hot',
        },
      ],
      discount_amount: '0.50',
      completed: true,
    })
  })
})
