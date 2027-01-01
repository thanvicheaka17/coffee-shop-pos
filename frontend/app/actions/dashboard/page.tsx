import type { Handle } from 'remix/component'

import type { Currency, Dashboard, ShopSettings } from '../../api/types.ts'
import { routes } from '../../routes.ts'
import { Empty } from '../../ui/components.tsx'
import { addDays } from '../../ui/dates.ts'
import { Layout } from '../../ui/layout.tsx'
import { initials } from '../../ui/public/initials.ts'
import { formatMoney, parseMoney } from '../../ui/public/money.ts'
import { OrderTable } from '../orders/table.tsx'
import { orderCount, SalesChart } from './chart.tsx'
import { LiveUpdates } from './public/live-updates.tsx'
import { PRESETS, sparkline } from './scale.ts'

export function DashboardPage(
  handle: Handle<{ data: Dashboard; today: string; shop: ShopSettings; timeZone: string }>,
) {
  return () => {
    let { data, today, shop, timeZone } = handle.props
    let { date_from: from, date_to: to } = data
    let days = (Date.parse(to) - Date.parse(from)) / 86_400_000 + 1
    let money = (amount: string, currency: Currency) =>
      formatMoney(amount, currency, shop.currency_display)
    // A currency the shop turned off is only shown when the period still has orders in it.
    let currencies = data.currencies.filter(
      (item) => shop.supported_currencies.includes(item.currency) || item.order_count > 0,
    )
    let usd = currencies.find((item) => item.currency === 'USD')
    // Orders are in USD. Only a shop that turned USD off gets a chart of its KHR sales.
    let main = usd ?? currencies[0]
    let hasSales = main !== undefined && main.order_count > 0
    let sold = currencies.reduce((sum, item) => sum + item.order_count, 0)
    // Hours and days that are still to come would look like a fall to zero.
    let now = localTime(new Date(), timeZone)
    let points = data.points.filter((point) => point.start <= now)
    let running = to >= today
    let period = `${days === 1 ? 'the day before' : `the ${days} days before`}${running ? ', up to this time' : ''}`
    let mostSold = data.top_products[0]?.quantity ?? 1

    return (
      <Layout title="Dashboard">
        <LiveUpdates />
        <div class="mb-5 flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Period" class="flex gap-1 rounded-xl bg-white p-1 ring-1 ring-ink-200">
            {PRESETS.map((preset) => {
              let start = addDays(today, 1 - preset.days)
              return (
                <a
                  key={preset.days}
                  href={`${routes.home.href()}?${new URLSearchParams({ from: start, to: today })}`}
                  data-rmx-document
                  aria-current={from === start && to === today ? 'true' : undefined}
                  class="flex min-h-10 items-center rounded-lg px-3.5 text-sm font-semibold whitespace-nowrap text-ink-600 transition-colors hover:text-ink-900 aria-[current=true]:bg-brand-800 aria-[current=true]:text-white"
                >
                  {preset.label}
                </a>
              )
            })}
          </nav>
          <form
            method="get"
            action={routes.home.href()}
            data-rmx-document
            class="flex flex-wrap items-center gap-2 text-sm"
          >
            <input
              class="input w-38"
              type="date"
              name="from"
              aria-label="From"
              defaultValue={from}
            />
            to
            <input class="input w-38" type="date" name="to" aria-label="To" defaultValue={to} />
            <button class="btn" type="submit">
              Apply
            </button>
          </form>
        </div>

        <dl class="mb-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {usd && (
            <Figure
              label="Sales"
              value={money(usd.sales_value, 'USD')}
              now={Number(usd.sales_value)}
              before={Number(usd.previous_sales_value)}
              period={period}
              trend={points.map((point) => Number(point.sales_value.USD))}
              color="blue"
              note={orderCount(usd.order_count)}
            />
          )}
          {usd && (
            <Figure
              label="Average order"
              value={formatMoney(
                average(usd.sales_value, usd.order_count),
                'USD',
                shop.currency_display,
              )}
              now={Number(average(usd.sales_value, usd.order_count))}
              before={Number(average(usd.previous_sales_value, usd.previous_order_count))}
              period={period}
              trend={points.map(
                (point) => Number(point.sales_value.USD) / (point.order_count.USD || 1),
              )}
              color="violet"
              note="Per order"
            />
          )}
          <Figure
            label="All orders"
            value={data.order_count.toLocaleString('en')}
            now={data.order_count}
            before={data.previous_order_count}
            period={period}
            trend={points.map((point) => point.all_orders)}
            color="amber"
            note={`${data.today_count} today`}
          />
          <Figure
            label="Items sold"
            value={data.items_sold.toLocaleString('en')}
            now={data.items_sold}
            before={data.previous_items_sold}
            period={period}
            trend={points.map((point) => point.items_sold)}
            color="teal"
            note={sold === 0 ? 'Nothing sold yet' : `${(data.items_sold / sold).toFixed(1)} per order`}
          />
        </dl>

        <div
          class={`mb-8 grid gap-4 ${hasSales ? 'xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]' : ''}`}
        >
          {hasSales ? (
            <SalesChart
              currency={main.currency}
              interval={data.interval}
              points={data.points}
              display={shop.currency_display}
            />
          ) : (
            <Empty>No sales in this period.</Empty>
          )}
          <section class="card min-w-0">
            <h2>Top products</h2>
            <p class="mb-4 text-sm text-ink-600">Number sold, without cancelled orders</p>
            {data.top_products.length === 0 && (
              <p class="py-6 text-center text-sm text-ink-600">Nothing sold in this period.</p>
            )}
            <ol class="grid gap-4">
              {data.top_products.map((product) => (
                <li key={product.product_id} class="flex items-center gap-3">
                  {product.image_url ? (
                    <img
                      class="size-12 shrink-0 rounded-xl bg-ink-100 object-cover"
                      src={product.image_url}
                      alt=""
                      loading="lazy"
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      class="grid size-12 shrink-0 place-items-center rounded-xl bg-brand-100 font-bold text-brand-800"
                    >
                      {initials(product.name)}
                    </span>
                  )}
                  <div class="min-w-0 flex-1">
                    <div class="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                      <span class="font-semibold">{product.name}</span>
                      <span class="text-ink-600 tabular-nums">
                        {(['USD', 'KHR'] as const)
                          .filter((currency) => parseMoney(product.item_value[currency]))
                          .map((currency) => money(product.item_value[currency], currency))
                          .join(' and ')}
                      </span>
                    </div>
                    <div class="mt-1.5 flex items-center gap-2">
                      <span
                        class="h-3 min-w-1 rounded-r bg-chart"
                        style={{ width: `calc((100% - 3.5rem) * ${product.quantity / mostSold})` }}
                      />
                      <span class="text-sm font-bold tabular-nums">
                        {product.quantity.toLocaleString('en')}
                        <span class="sr-only"> sold</span>
                      </span>
                    </div>
                  </div>
                </li>
              ))}
            </ol>
          </section>
        </div>

        <div class="mb-3 flex items-center justify-between">
          <h2 class="text-lg">Recent orders</h2>
          <a
            class="link text-sm"
            href={`${routes.orders.index.href()}?${new URLSearchParams({ from, to })}`}
            data-rmx-document
          >
            View all
          </a>
        </div>
        <OrderTable
          orders={data.recent_orders}
          shop={shop}
          timeZone={timeZone}
          empty="No orders in this period."
        />
      </Layout>
    )
  }
}

/** In cents, rounded to the nearest one. */
function average(total: string, count: number): bigint {
  if (count === 0) return 0n
  let orders = BigInt(count)
  return ((parseMoney(total) ?? 0n) + orders / 2n) / orders
}

/** Such as 2027-01-01T09:30, to compare with the start of a point. */
function localTime(time: Date, timeZone: string): string {
  return new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone })
    .format(time)
    .replace(' ', 'T')
}

/** A card: a number, whether it went up or down, and a small line of the period in its color. */
function Figure(
  handle: Handle<{
    label: string
    value: string
    now: number
    before: number
    period: string
    trend: number[]
    color: keyof typeof COLORS
    note: string
  }>,
) {
  return () => {
    let { label, value, now, before, period, trend, note } = handle.props
    let color = COLORS[handle.props.color]
    let line = sparkline(trend)
    return (
      <div class="card flex flex-col">
        <dt class="flex min-h-6 items-center justify-between gap-2 text-sm text-ink-600">
          <span class="whitespace-nowrap">{label}</span>
          <span class={`badge ${color.badge}`}>{note}</span>
        </dt>
        <dd class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <span class="text-3xl font-bold tracking-tight">{value}</span>
          <Change now={now} before={before} period={period} />
        </dd>
        <dd aria-hidden="true" class={`mt-auto h-14 pt-4 ${color.line}`}>
          {line && (
            <svg
              viewBox="0 0 100 40"
              preserveAspectRatio="none"
              class="size-full overflow-visible"
              fill="none"
            >
              <path d={`${line}V40H0Z`} fill="currentColor" opacity="0.1" />
              <path
                d={line}
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
                vector-effect="non-scaling-stroke"
              />
            </svg>
          )}
        </dd>
      </div>
    )
  }
}

/** Each card has its own color, for its badge and its line. */
const COLORS = {
  blue: { badge: 'bg-blue-50 text-blue-800 ring-blue-200', line: 'text-blue-500' },
  violet: { badge: 'bg-violet-50 text-violet-800 ring-violet-200', line: 'text-violet-500' },
  amber: { badge: 'bg-amber-50 text-amber-800 ring-amber-200', line: 'text-amber-500' },
  teal: { badge: 'bg-teal-50 text-teal-800 ring-teal-200', line: 'text-teal-500' },
}

/** Compares with the equally long period just before. Without anything in that one, nothing. */
function Change(handle: Handle<{ now: number; before: number; period: string }>) {
  return () => {
    let { now, before, period } = handle.props
    if (before === 0) return null
    let percent = Math.round(((now - before) / before) * 100)
    if (percent === 0) {
      return (
        <span class="badge bg-ink-100 text-ink-600 ring-ink-200" title={`Same as ${period}`}>
          0%<span class="sr-only"> change from {period}</span>
        </span>
      )
    }
    let up = percent > 0
    return (
      <span
        class={`badge ${up ? 'bg-brand-50 text-brand-800 ring-brand-200' : 'bg-red-50 text-red-800 ring-red-200'}`}
        title={`Compared with ${period}`}
      >
        {up ? '▲' : '▼'} {Math.abs(percent).toLocaleString('en')}%
        <span class="sr-only">{` ${up ? 'more' : 'less'} than ${period}`}</span>
      </span>
    )
  }
}
