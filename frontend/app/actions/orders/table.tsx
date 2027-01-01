import type { Handle } from 'remix/component'

import type { OrderListItem, OrderSummary, ShopSettings } from '../../api/types.ts'
import { routes } from '../../routes.ts'
import { EmptyRow, StatusBadge, Time } from '../../ui/components.tsx'
import { formatMoney } from '../../ui/public/money.ts'

export const ORDER_TYPES = { dine_in: 'Dine-in', takeaway: 'Takeaway' }

export function OrderTable(
  handle: Handle<{
    orders: (OrderSummary | OrderListItem)[]
    shop: ShopSettings
    timeZone: string
    /** What to say when there are none. */
    empty: string
    /** Numbers the rows, starting with this one. */
    firstRow?: number
  }>,
) {
  return () => {
    let { orders, shop, timeZone, empty, firstRow } = handle.props
    return (
      <div class="table-wrap">
        <table class="table">
          <thead>
            <tr>
              {firstRow && <th>#</th>}
              <th>Order</th>
              <th>Customer</th>
              <th>Type</th>
              <th class="max-[1400px]:hidden">Currency</th>
              <th class="text-right">Order total</th>
              <th>Status</th>
              <th>Cashier</th>
              <th>Date</th>
            </tr>
          </thead>
          <tbody>
            {orders.length === 0 && <EmptyRow>{empty}</EmptyRow>}
            {orders.map((order, index) => (
              <tr key={order.id}>
                {firstRow && <td class="text-ink-600 tabular-nums">{firstRow + index}</td>}
                <td>
                  <a class="link whitespace-nowrap" href={routes.orders.show.href({ orderId: order.id })}>
                    {order.order_number}
                  </a>
                </td>
                <td>{order.customer_name}</td>
                <td>{ORDER_TYPES[order.order_type]}</td>
                <td class="max-[1400px]:hidden">{order.currency}</td>
                <td class="text-right font-semibold tabular-nums">
                  {formatMoney(order.total_amount, order.currency, shop.currency_display)}
                </td>
                <td>
                  <StatusBadge status={order.status} />
                </td>
                <td>{'cashier' in order ? order.cashier.name : ''}</td>
                <td class="whitespace-nowrap">
                  <Time iso={order.created_at} timeZone={timeZone} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )
  }
}
