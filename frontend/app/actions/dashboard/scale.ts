import type { Currency } from '../../api/types.ts'
import { addDays } from '../../ui/dates.ts'

/** Round axis values from 0 to just above the highest value, in at most five steps. */
export function axisTicks(highest: number): number[] {
  if (highest <= 0) return [0, 1]
  let power = 10 ** Math.floor(Math.log10(highest / 5))
  let step = [1, 2, 5, 10].map((factor) => factor * power).find((size) => highest / size <= 5)!
  let count = Math.ceil(highest / step - 1e-9)
  // Multiplying whole numbers avoids results such as 0.30000000000000004.
  return Array.from({ length: count + 1 }, (_, index) => Number((index * step).toPrecision(12)))
}

/** 25000 -> "25K". Short enough for an axis. */
export function shortAmount(amount: number, currency: Currency): string {
  let text = new Intl.NumberFormat('en', {
    notation: amount >= 10_000 ? 'compact' : 'standard',
    maximumFractionDigits: 2,
  }).format(amount)
  return currency === 'USD' ? `$${text}` : `${text}៛`
}

/** The path of a small line from 0 to the highest value, on a canvas of 100 x 40. */
export function sparkline(values: number[]): string | null {
  if (values.length < 2) return null
  let highest = Math.max(...values, 0) || 1
  let points = values.map((value, index) => {
    let x = (index / (values.length - 1)) * 100
    // A little room, so that the line is not cut off at the top and bottom.
    let y = 38 - (value / highest) * 36
    return `${Number(x.toFixed(2))} ${Number(y.toFixed(2))}`
  })
  return `M${points.join('L')}`
}

export const PRESETS = [
  { days: 1, label: 'Today' },
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 90, label: '90 days' },
]
const MAX_DAYS = 731

/** The first and last day to show. Without usable dates in the URL, only today. */
export function readPeriod(params: URLSearchParams, today: string): { from: string; to: string } {
  let read = (name: string) => {
    let day = params.get(name) ?? ''
    // Also refuses dates such as 31 February, which would move to March.
    return /^2\d{3}-\d{2}-\d{2}$/.test(day) && addDays(day, 0) === day ? day : null
  }
  let from = read('from')
  let to = read('to') ?? (from && from > today ? from : today)
  from ??= to
  if (from > to) [from, to] = [to, from]
  let earliest = addDays(to, 1 - MAX_DAYS)
  return { from: from < earliest ? earliest : from, to }
}
