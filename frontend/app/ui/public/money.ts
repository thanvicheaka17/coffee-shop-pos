import type { Currency, CurrencyDisplay, KhrRoundingRule, Price } from '../../api/types.ts'

// Money is counted in hundredths as BigInt, so nothing is ever rounded by floating point.

/** "2.50" -> 250n. Null when the text is not an amount with at most two decimals. */
export function parseMoney(text: string): bigint | null {
  let match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(text.trim())
  if (!match) return null
  return BigInt(match[1]) * 100n + BigInt((match[2] ?? '').padEnd(2, '0'))
}

/** 250n -> "2.50" */
export function toDecimal(amount: bigint): string {
  let digits = String(amount).padStart(3, '0')
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`
}

export function formatMoney(
  amount: bigint | string,
  currency: Currency,
  display: CurrencyDisplay = 'symbol',
): string {
  let value = typeof amount === 'bigint' ? amount : parseMoney(amount)
  if (value === null) return `${amount} ${currency}`
  let [whole, cents] = toDecimal(value).split('.')
  whole = whole.replace(/\B(?=(\d{3})+$)/g, ',')
  let number = currency === 'KHR' && cents === '00' ? whole : `${whole}.${cents}`
  if (display === 'code') return `${number} ${currency}`
  return currency === 'USD' ? `$${number}` : `${number}៛`
}

/** A USD amount in riel, to show only. `khrRate` is riel for 1 USD. */
export const toKhr = (usd: bigint, khrRate: number): bigint => usd * BigInt(khrRate)

export function priceIn(prices: Price[], currency: Currency): bigint | null {
  let price = prices.find((price) => price.currency === currency)
  return price ? parseMoney(price.price) : null
}

/** Same rule as the backend. Applies once, to the final total. */
export function roundTotal(amount: bigint, currency: Currency, rule: KhrRoundingRule): bigint {
  if (currency !== 'KHR' || rule === 'none') return amount
  let step = 10_000n // 100 riel
  let add = rule === 'up_100' ? step - 1n : rule === 'nearest_100' ? step / 2n : 0n
  return ((amount + add) / step) * step
}
