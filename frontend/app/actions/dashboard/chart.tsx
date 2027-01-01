import type { Handle } from 'remix/component'

import type { Currency, CurrencyDisplay, Dashboard, SalesPoint } from '../../api/types.ts'
import { clock } from '../../ui/dates.ts'
import { formatMoney, parseMoney } from '../../ui/public/money.ts'
import { axisTicks, shortAmount } from './scale.ts'

type Interval = Dashboard['interval']

// The API sends local times without a zone. Reading them as UTC keeps them unchanged.
const format = (start: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('en-GB', { ...options, timeZone: 'UTC' }).format(new Date(`${start}Z`))

const hour = (start: string) => clock(new Date(`${start}Z`), { hour: 'numeric', timeZone: 'UTC' })

const SHORT: Record<Interval, (start: string) => string> = {
  hour,
  day: (start) => format(start, { day: 'numeric', month: 'short' }),
  week: (start) => format(start, { day: 'numeric', month: 'short' }),
  month: (start) => format(start, { month: 'short', year: '2-digit' }),
}
const LONG: Record<Interval, (start: string) => string> = {
  hour: (start) => `From ${hour(start)}`,
  day: (start) => format(start, { weekday: 'short', day: 'numeric', month: 'short' }),
  week: (start) => `Week of ${format(start, { day: 'numeric', month: 'short' })}`,
  month: (start) => format(start, { month: 'long', year: 'numeric' }),
}

export const orderCount = (count: number) => `${count} ${count === 1 ? 'order' : 'orders'}`

/** Sales of one currency as columns. USD is the main currency, so only others are named. */
export function SalesChart(
  handle: Handle<{
    currency: Currency
    interval: Interval
    points: SalesPoint[]
    display: CurrencyDisplay
  }>,
) {
  return () => {
    let { currency, interval, points, display } = handle.props
    let columns = points.map((point) => {
      let value = parseMoney(point.sales_value[currency]) ?? 0n
      return {
        start: point.start,
        value,
        money: formatMoney(value, currency, display),
        orders: orderCount(point.order_count[currency]),
      }
    })
    let highest = columns.reduce((best, item) => (item.value > best.value ? item : best))
    let ticks = axisTicks(Number(highest.value) / 100)
    let top = ticks[ticks.length - 1]
    let labelEvery = Math.ceil(columns.length / 8)

    return (
      <section class="card flex min-w-0 flex-col">
        <h2>
          {currency === 'USD' ? 'Sales' : `${currency} sales`} by {interval}
        </h2>
        <p class="text-sm text-ink-600">Order totals, without cancelled orders</p>

        <div
          role="img"
          aria-label={`Highest: ${highest.money}, ${LONG[interval](highest.start)}`}
          class="mt-10 grid flex-1 grid-cols-[auto_minmax(0,1fr)] grid-rows-[minmax(13rem,1fr)_auto] gap-x-3"
        >
          <div class="relative text-right text-xs text-ink-600 tabular-nums">
            {/* The widest label sets the width of the axis. */}
            <span class="invisible">{shortAmount(top, currency)}</span>
            {ticks.map((tick) => (
              <span
                key={tick}
                class="absolute right-0 translate-y-1/2 leading-none whitespace-nowrap"
                style={{ bottom: `${(tick / top) * 100}%` }}
              >
                {shortAmount(tick, currency)}
              </span>
            ))}
          </div>
          <div class="relative">
            {ticks.map((tick) => (
              <span
                key={tick}
                class={`absolute inset-x-0 border-t ${tick === 0 ? 'border-ink-300' : 'border-ink-100'}`}
                style={{ bottom: `${(tick / top) * 100}%` }}
              />
            ))}
            <div class="absolute inset-0 flex">
              {columns.map((column, index) => {
                let height = `${(Number(column.value) / 100 / top) * 100}%`
                let place = index / columns.length
                let side =
                  place < 0.2 ? 'left-0' : place >= 0.8 ? 'right-0' : 'left-1/2 -translate-x-1/2'
                return (
                  <div
                    key={column.start}
                    class="group relative flex min-w-0 flex-1 items-end justify-center px-px hover:bg-ink-50/80"
                  >
                    <span
                      class="w-full max-w-6 rounded-t bg-chart transition-colors group-hover:bg-brand-900"
                      style={{ height }}
                    />
                    <span
                      class={`pointer-events-none absolute z-10 mb-2 hidden rounded-lg bg-brand-950 px-3 py-2 text-xs whitespace-nowrap text-brand-100 shadow-lg group-hover:block ${side}`}
                      style={{ bottom: height }}
                    >
                      <strong class="block text-sm text-white tabular-nums">{column.money}</strong>
                      {LONG[interval](column.start)}, {column.orders}
                    </span>
                  </div>
                )
              })}
            </div>
          </div>
          <span />
          <div class="mt-2 flex h-4 text-xs text-ink-600">
            {columns.map((column, index) => (
              <span key={column.start} class="relative min-w-0 flex-1">
                {index % labelEvery === 0 && (
                  <span
                    class={`absolute whitespace-nowrap ${(index / labelEvery) % 2 === 1 ? 'max-sm:hidden' : ''} ${labelEvery > 1 && index === 0 ? 'left-0' : 'left-1/2 -translate-x-1/2'}`}
                  >
                    {SHORT[interval](column.start)}
                  </span>
                )}
              </span>
            ))}
          </div>
        </div>
      </section>
    )
  }
}
