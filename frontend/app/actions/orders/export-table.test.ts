import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import type { OrderListItem } from '../../api/types.ts'
import { orderTable } from './export-table.ts'

const ORDER: OrderListItem = {
  id: 'o1',
  order_number: 'ORD-000001',
  customer_id: null,
  customer_name: 'Walk-in',
  order_type: 'dine_in',
  currency: 'USD',
  subtotal: '8.00',
  discount_amount: '0.50',
  total_amount: '7.50',
  status: 'completed',
  created_at: '2026-12-31T18:05:00Z',
  cashier: { id: 'u', name: 'Ann' },
}

describe('orderTable', () => {
  it('has one row per order, with the day and time of the time zone', () => {
    let { header, totals, rows } = orderTable([ORDER], 'Asia/Phnom_Penh')
    assert.equal(
      header.join(),
      'Order number,Date,Customer,Order type,Status,Cashier,Currency,Subtotal,Discount,Total',
    )
    assert.equal(totals.join('|'), 'TOTAL,,,,,,USD,8.00,0.50,7.50')
    assert.equal(
      rows.join('|'),
      'ORD-000001,2027-01-01 1:05 AM,Walk-in,Dine-in,completed,Ann,USD,8.00,0.50,7.50',
    )
  })

  it('adds up each currency, without cancelled orders', () => {
    let orders: OrderListItem[] = [
      ORDER,
      { ...ORDER, subtotal: '0.30', discount_amount: '0.00', total_amount: '0.30' },
      { ...ORDER, status: 'cancelled' },
      { ...ORDER, currency: 'KHR', subtotal: '6000', discount_amount: '0', total_amount: '6000' },
    ]
    assert.deepEqual(
      orderTable(orders, 'UTC').totals.map((row) => row.join()),
      [
        'TOTAL (without cancelled),,,,,,USD,8.30,0.50,7.80',
        'TOTAL (without cancelled),,,,,,KHR,6000.00,0.00,6000.00',
      ],
    )
    assert.equal(orderTable([], 'UTC').totals.length, 0)
  })
})
