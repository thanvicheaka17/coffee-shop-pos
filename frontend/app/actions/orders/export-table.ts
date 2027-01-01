import type { OrderListItem } from '../../api/types.ts'
import { clock, today } from '../../ui/dates.ts'
import { parseMoney, toDecimal } from '../../ui/public/money.ts'
import { ORDER_TYPES } from './table.tsx'

const COLUMNS = [
  'Order number',
  'Date',
  'Customer',
  'Order type',
  'Status',
  'Cashier',
  'Currency',
  'Subtotal',
  'Discount',
  'Total',
]

/** The header, the sums and the orders of an export, as text. */
export function orderTable(orders: OrderListItem[], timeZone: string) {
  let rows = orders.map((order) => {
    let time = new Date(order.created_at)
    return [
      order.order_number,
      // Such as 2027-01-01 11:58 AM. Every spreadsheet reads a day in this order the same way.
      `${today(timeZone, time)} ${clock(time, { hour: 'numeric', minute: '2-digit', timeZone })}`,
      order.customer_name,
      ORDER_TYPES[order.order_type],
      order.status,
      order.cashier.name,
      order.currency,
      order.subtotal,
      order.discount_amount,
      order.total_amount,
    ]
  })
  return { header: COLUMNS, totals: totals(orders), rows }
}

/** One row per currency. As on the dashboard, cancelled orders do not count. */
function totals(orders: OrderListItem[]): string[][] {
  let sales = orders.filter((order) => order.status !== 'cancelled')
  let label = sales.length < orders.length ? 'TOTAL (without cancelled)' : 'TOTAL'
  return [...new Set(sales.map((order) => order.currency))].sort().reverse().map((currency) => {
    let sum = (field: 'subtotal' | 'discount_amount' | 'total_amount') =>
      toDecimal(
        sales
          .filter((order) => order.currency === currency)
          .reduce((total, order) => total + parseMoney(order[field])!, 0n),
      )
    return [
      label,
      ...Array<string>(5).fill(''),
      currency,
      sum('subtotal'),
      sum('discount_amount'),
      sum('total_amount'),
    ]
  })
}
