import * as assert from 'remix/assert'
import { describe, it } from 'remix/test'

import type { OrderListItem } from '../../api/types.ts'
import { ordersXlsx } from './xlsx.ts'

const ORDER: OrderListItem = {
  id: 'o1',
  order_number: 'ORD-000001',
  customer_id: null,
  customer_name: '=1+1 <Sok> & សុខ',
  order_type: 'dine_in',
  currency: 'USD',
  subtotal: '8.00',
  discount_amount: '0.50',
  total_amount: '7.50',
  status: 'completed',
  created_at: '2026-12-31T18:05:00Z',
  cashier: { id: 'u', name: 'Ann' },
}

describe('ordersXlsx', () => {
  it('has a bold header and bold sums, then the orders', () => {
    // The files inside are not compressed, so the sheet can be read as it is.
    let file = new TextDecoder().decode(ordersXlsx([ORDER], 'Asia/Phnom_Penh'))
    let [header, total, order] = file.match(/<row>.*?<\/row>/g)!
    assert.match(header, /<c s="1" t="inlineStr"><is><t xml:space="preserve">Order number</)
    assert.match(total, /<c s="1" t="inlineStr"><is><t xml:space="preserve">TOTAL</)
    assert.match(total, /<c s="4"><v>7\.50<\/v><\/c><\/row>$/)
    // 1 January 2027, 1:05 AM.
    assert.match(order, /<c s="2"><v>46388\.0451388/)
    assert.match(order, />=1\+1 &lt;Sok> &amp; សុខ</)
  })
})
