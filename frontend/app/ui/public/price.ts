import type { Currency } from '../../api/types.ts'
import { parseMoney } from './money.ts'

/** What is wrong with a typed price, or null. Used while typing and again on the server. */
export function priceProblem(text: string, currency: Currency, required: boolean): string | null {
  text = text.trim()
  if (!text) return required ? `Enter the ${currency} price.` : null
  let amount = parseMoney(text)
  if (amount === null) {
    return `Use only digits, such as ${currency === 'USD' ? '2.50' : '10000'}.`
  }
  if (amount === 0n) return 'The price must be more than 0.'
  if (currency === 'KHR' && amount % 100n !== 0n) return 'Use whole riel, such as 10000.'
  return null
}

/** "2.25" at 4000 -> "9000", in whole 100 riel. Empty without a USD amount. Same as the backend. */
export function toKhr(usd: string, rate: number): string {
  let amount = parseMoney(usd)
  if (amount === null) return ''
  if (amount === 0n) return '0'
  let hundreds = (amount * BigInt(rate) + 5_000n) / 10_000n
  return String((hundreds || 1n) * 100n)
}
