import type { Handle } from 'remix/component'

import type {
  CurrentUser,
  OrderDetail,
  OrderListItem,
  OrderStatus,
  Page,
  PaperSize,
  Receipt,
  ShopSettings,
} from '../../api/types.ts'
import { can } from '../../middleware/app.ts'
import { routes } from '../../routes.ts'
import { Document } from '../document.tsx'
import {
  Dialog,
  Field,
  Filters,
  Form,
  FormActions,
  Pagination,
  Select,
  StatusBadge,
  Thumb,
  Time,
} from '../../ui/components.tsx'
import { today } from '../../ui/dates.ts'
import { Layout } from '../../ui/layout.tsx'
import { firstRow } from '../../ui/pages.ts'
import { Icon } from '../../ui/public/icon.tsx'
import { formatMoney, parseMoney, roundTotal, toKhr } from '../../ui/public/money.ts'
import { ORDER_TYPES, OrderTable } from './table.tsx'

const STATUSES: OrderStatus[] = ['pending', 'preparing', 'ready', 'completed', 'cancelled']

const NEXT_STEP: Partial<Record<OrderStatus, { status: OrderStatus; label: string }>> = {
  pending: { status: 'preparing', label: 'Start preparing' },
  preparing: { status: 'ready', label: 'Mark ready' },
  ready: { status: 'completed', label: 'Mark completed' },
}

export function OrderListPage(
  handle: Handle<{
    orders: Page<OrderListItem>
    shop: ShopSettings
    timeZone: string
    params: URLSearchParams
  }>,
) {
  return () => {
    let { orders, shop, timeZone, params } = handle.props
    let any = { value: '', label: 'All' }
    return (
      <Layout
        title="Orders"
        actions={
          <button class="btn" type="button" data-dialog="export-orders" aria-haspopup="dialog">
            <Icon name="download" />
            Export Excel
          </button>
        }
      >
        <Dialog id="export-orders" title="Export orders">
          <form
            class="grid gap-4"
            method="get"
            action={routes.orders.export.href()}
            data-rmx-document
            data-download
          >
            <p class="text-sm text-ink-600">
              Downloads every order from these days, with the total at the top. Cancelled orders are
              listed but not added to the total.
            </p>
            <div class="grid gap-4 sm:grid-cols-2">
              <Field
                label="From"
                name="from"
                type="date"
                required
                value={params.get('from') || params.get('to') || today(timeZone)}
              />
              <Field
                label="To"
                name="to"
                type="date"
                required
                value={params.get('to') || today(timeZone)}
              />
            </div>
            <FormActions label="Download Excel" />
          </form>
        </Dialog>
        <Filters action={routes.orders.index.href()}>
          <Field
            label="Order number or customer"
            name="query"
            type="search"
            maxLength={255}
            value={params.get('query')}
          />
          <Select
            label="Status"
            name="status"
            value={params.get('status')}
            options={[any, ...STATUSES.map((status) => ({ value: status, label: status }))]}
          />
          <Select
            label="Order type"
            name="order_type"
            value={params.get('order_type')}
            options={[
              any,
              ...Object.entries(ORDER_TYPES).map(([value, label]) => ({ value, label })),
            ]}
          />
          <Field label="From" name="from" type="date" value={params.get('from')} />
          <Field label="To" name="to" type="date" value={params.get('to')} />
        </Filters>
        <OrderTable
          orders={orders.items}
          shop={shop}
          timeZone={timeZone}
          empty="No orders found."
          firstRow={firstRow(orders)}
        />
        <Pagination {...orders} />
      </Layout>
    )
  }
}

export function OrderPage(
  handle: Handle<{ order: OrderDetail; shop: ShopSettings; timeZone: string; user: CurrentUser }>,
) {
  return () => {
    let { order, shop, timeZone, user } = handle.props
    let money = (amount: string) => formatMoney(amount, order.currency, shop.currency_display)
    let next = NEXT_STEP[order.status]
    let params = { orderId: order.id }
    let total = parseMoney(order.total_amount)
    // Only shown. The order itself is in USD.
    let inKhr =
      total !== null && order.currency === 'USD' && shop.supported_currencies.includes('KHR')
        ? roundTotal(toKhr(total, shop.khr_rate), 'KHR', shop.khr_rounding_rule)
        : null
    let count = order.items.reduce((sum, item) => sum + item.quantity, 0)
    return (
      <Layout
        title={`Order ${order.order_number}`}
        actions={
          <>
            {can(user, 'receipts.view') && (
              <a class="btn" href={routes.orders.receipt.href(params)}>
                <Icon name="print" />
                Receipt
              </a>
            )}
            {next && can(user, 'orders.update_status') && (
              <Form action={routes.orders.status.href(params)} class="block">
                <input type="hidden" name="status" value={next.status} />
                <button class="btn btn-primary" type="submit">
                  {next.label}
                </button>
              </Form>
            )}
            {next && can(user, 'orders.cancel') && (
              <button class="btn btn-danger" type="button" data-dialog="cancel-order">
                Cancel order
              </button>
            )}
          </>
        }
      >
        <Dialog id="cancel-order" title={`Cancel order ${order.order_number}?`}>
          <Form action={routes.orders.cancel.href(params)}>
            <p class="text-sm text-ink-600">This can’t be undone.</p>
            <Field label="Reason" name="reason" required multiline />
            <div class="form-actions">
              <button class="btn" type="button" data-close>
                Keep order
              </button>
              <button class="btn btn-delete" type="submit">
                Cancel order
              </button>
            </div>
          </Form>
        </Dialog>

        <div class="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
          <section class="card">
            <div class="flex items-center justify-between gap-3">
              <h2>Items</h2>
              <span class="text-sm text-ink-600">
                {count} {count === 1 ? 'item' : 'items'}
              </span>
            </div>
            <ul class="mt-2 divide-y divide-ink-100">
              {order.items.map((item) => (
                <li key={item.id} class="flex items-start gap-3 py-3 text-sm">
                  <Thumb name={item.product_name} src={item.image_url} />
                  <div class="min-w-0 flex-1">
                    <p class="text-[0.9375rem] leading-snug font-semibold">
                      {item.product_name}
                      {item.variant_name && (
                        <span class="font-normal text-ink-600"> {item.variant_name}</span>
                      )}
                    </p>
                    <p class="text-ink-600 tabular-nums">
                      {money(item.unit_price)} × {item.quantity}
                    </p>
                    {item.modifiers.map((modifier) => (
                      <p key={modifier.modifier_id ?? modifier.modifier_name} class="text-ink-600">
                        + {modifier.modifier_name} ({money(modifier.additional_price)})
                      </p>
                    ))}
                    {item.notes && <p class="italic">{item.notes}</p>}
                  </div>
                  <p class="text-[0.9375rem] font-bold tabular-nums">{money(item.subtotal)}</p>
                </li>
              ))}
            </ul>
            <dl class="grid grid-cols-2 items-baseline gap-y-1.5 border-t border-ink-200 pt-4 text-sm tabular-nums [&>dd]:text-right">
              <dt class="text-ink-600">Subtotal</dt>
              <dd>{money(order.subtotal)}</dd>
              {Number(order.discount_amount) > 0 && (
                <>
                  <dt class="text-ink-600">Discount</dt>
                  <dd>−{money(order.discount_amount)}</dd>
                </>
              )}
              <dt class="text-base font-semibold">Order total</dt>
              <dd class="text-2xl font-bold tracking-tight">{money(order.total_amount)}</dd>
              {inKhr !== null && (
                <>
                  <dt class="text-ink-600">In KHR, at today’s rate</dt>
                  <dd class="text-ink-600">
                    ≈ {formatMoney(inKhr, 'KHR', shop.currency_display)}
                  </dd>
                </>
              )}
            </dl>
          </section>

          <div class="grid grid-cols-[minmax(0,1fr)] gap-4">
            <section class="card">
              <div class="mb-4 flex items-center justify-between gap-3">
                <h2>Details</h2>
                <StatusBadge status={order.status} />
              </div>
              <dl class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-6 gap-y-3 text-sm [&>dd]:text-right [&>dd]:font-medium [&>dd]:break-words [&>dt]:text-ink-600">
                <dt>Customer</dt>
                <dd>{order.customer_name}</dd>
                <dt>Type</dt>
                <dd>{ORDER_TYPES[order.order_type]}</dd>
                <dt>Cashier</dt>
                <dd>{order.cashier.name}</dd>
                <dt>Currency</dt>
                <dd>{order.currency}</dd>
                <dt>Created</dt>
                <dd>
                  <Time iso={order.created_at} timeZone={timeZone} />
                </dd>
                {order.notes && (
                  <>
                    <dt>Notes</dt>
                    <dd>{order.notes}</dd>
                  </>
                )}
              </dl>
            </section>
            <section class="card">
              <h2 class="mb-4">Status history</h2>
              <ol class="text-sm">
                {order.status_history.map((change, index) => (
                  <li key={change.new_status} class="relative pb-5 pl-6 last:pb-0">
                    {/* The line to the next step. */}
                    {index < order.status_history.length - 1 && (
                      <span
                        aria-hidden="true"
                        class="absolute top-3 -bottom-3 left-[0.3125rem] w-0.5 bg-ink-200"
                      />
                    )}
                    <span
                      aria-hidden="true"
                      class={`absolute top-1.5 left-0 size-3 rounded-full ${change.new_status === 'cancelled' ? 'bg-red-600' : 'bg-brand-600'}`}
                    />
                    <StatusBadge status={change.new_status} />
                    <p class="mt-1 text-ink-600">
                      <Time iso={change.created_at} timeZone={timeZone} /> by{' '}
                      {change.changed_by.name}
                    </p>
                    {change.notes && <p class="mt-1">{change.notes}</p>}
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </div>
      </Layout>
    )
  }
}

/** Only the receipt and its buttons, without the menu. Printing leaves the buttons out. */
export function ReceiptPage(
  handle: Handle<{
    orderId: string
    receipt: Receipt
    shop: ShopSettings
    timeZone: string
    paper: PaperSize
    user: CurrentUser
  }>,
) {
  return () => {
    let { orderId, receipt, shop, timeZone, paper, user } = handle.props
    let { order } = receipt
    let money = (amount: string) => formatMoney(amount, order.currency, shop.currency_display)
    let line = 'flex justify-between gap-2'
    return (
      <Document title={`Receipt ${order.order_number} | Coffee Shop POS`}>
        <main class="p-4 print:p-0">
          <h1 class="sr-only">Receipt {order.order_number}</h1>
          <div class="mb-6 flex flex-wrap justify-center gap-2 print:hidden">
            {can(user, 'orders.create') && can(user, 'products.view') && (
              <a class="btn" href={routes.pos.index.href()} data-rmx-document>
                <Icon name="left" />
                POS
              </a>
            )}
            {can(user, 'orders.view') && (
              <a class="btn" href={routes.orders.show.href({ orderId })} data-rmx-document>
                Order details
              </a>
            )}
            {(['58mm', '80mm'] as const).map((size) => (
              <a
                key={size}
                class="btn aria-[current=true]:border-brand-800 aria-[current=true]:bg-brand-50"
                aria-current={size === paper ? 'true' : undefined}
                href={`${routes.orders.receipt.href({ orderId })}?paper=${size}`}
                data-rmx-document
              >
                {size}
              </a>
            ))}
            <button class="btn btn-primary" type="button" data-print>
              <Icon name="print" />
              Print
            </button>
          </div>
          <article
            class="receipt mx-auto box-border bg-white p-[3mm] font-mono text-xs text-black shadow-lg ring-1 ring-ink-200 print:mx-0 print:shadow-none print:ring-0"
            style={{ width: paper }}
          >
            <header class="text-center">
              {receipt.shop.name && <p class="text-sm font-bold">{receipt.shop.name}</p>}
              {receipt.shop.address && <p>{receipt.shop.address}</p>}
              {receipt.shop.phone && <p>{receipt.shop.phone}</p>}
            </header>
            {order.status === 'cancelled' && (
              <p class="my-2 border border-black text-center font-bold">CANCELLED</p>
            )}
            <div class="my-2 border-y border-dashed border-black py-2">
              <p>{order.order_number}</p>
              <p>
                <Time iso={order.created_at} timeZone={timeZone} />
              </p>
              <p>Cashier: {receipt.cashier_name}</p>
              <p>Customer: {order.customer_name}</p>
              <p>
                {ORDER_TYPES[order.order_type]}, {order.currency}
              </p>
            </div>
            {order.items.map((item, index) => (
              <div key={index} class="mb-2">
                <p>
                  {item.product_name}
                  {item.variant_name && ` (${item.variant_name})`}
                </p>
                {item.modifiers.map((modifier) => (
                  <p key={modifier.name} class="pl-2">
                    + {modifier.name}
                  </p>
                ))}
                <p class={line}>
                  <span>
                    {item.quantity} x {money(item.unit_price)}
                  </span>
                  <span>{money(item.subtotal)}</span>
                </p>
              </div>
            ))}
            <div class="border-t border-dashed border-black pt-2">
              <p class={line}>
                <span>Subtotal</span>
                <span>{money(order.subtotal)}</span>
              </p>
              <p class={line}>
                <span>Discount</span>
                <span>{money(order.discount_amount)}</span>
              </p>
              <p class={`${line} text-sm font-bold`}>
                <span>Order total</span>
                <span>{money(order.total_amount)}</span>
              </p>
            </div>
          </article>
        </main>
      </Document>
    )
  }
}
