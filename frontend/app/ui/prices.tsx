import type { Handle } from 'remix/component'

import { ApiError } from '../api/errors.ts'
import type { Currency, Price } from '../api/types.ts'
import { readText, type FormState } from './components.tsx'
import { priceProblem } from './public/price.ts'

const CURRENCIES = ['USD', 'KHR'] as const

/**
 * The prices of a product or variant, or an error for each wrong one. Without required currencies,
 * one price is enough. A blank price means the item cannot be sold in that currency.
 */
export function readPrices(formData: FormData, required: Currency[] = []): Price[] {
  let prices: Price[] = []
  let problems: Record<string, string> = {}
  for (let currency of CURRENCIES) {
    let name = `price_${currency}`
    let price = readText(formData, name)
    let problem = priceProblem(price, currency, required.includes(currency))
    if (problem) problems[name] = problem
    else if (price) prices.push({ currency, price })
  }
  if (Object.keys(problems).length > 0) throw new ApiError(422, 'Check the prices.', problems)
  if (prices.length === 0) throw new ApiError(422, 'Enter at least one price.')
  return prices
}

/** entry.ts checks these fields while they are filled in. */
export function PriceFields(
  handle: Handle<{ prices: Price[]; required?: Currency[]; khrRate: number; state?: FormState }>,
) {
  return () => {
    let { prices, required = [], khrRate, state } = handle.props
    return (
      <>
        {CURRENCIES.map((currency) => {
          let name = `price_${currency}`
          let id = `${handle.id}-${currency}`
          let error = state?.error.fieldErrors[name]
          let saved = prices.find((price) => price.currency === currency)?.price ?? ''
          let isRequired = required.includes(currency)
          return (
            <div key={currency} class="grid content-start gap-1.5">
              <label class="text-sm font-semibold" htmlFor={id}>
                {currency} price
                {isRequired && <span aria-hidden="true"> *</span>}
              </label>
              <div class="relative">
                <span
                  aria-hidden="true"
                  class="pointer-events-none absolute inset-y-0 left-3.5 grid place-items-center text-sm text-ink-500"
                >
                  {currency === 'USD' ? '$' : '៛'}
                </span>
                <input
                  id={id}
                  class="input pl-8 tabular-nums"
                  name={name}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder={currency === 'USD' ? '0.00' : '0'}
                  required={isRequired}
                  defaultValue={
                    state?.values[name] ?? (currency === 'KHR' ? saved.replace(/\.00$/, '') : saved)
                  }
                  data-price={currency}
                  data-khr-from={currency === 'KHR' ? 'price_USD' : undefined}
                  data-khr-rate={currency === 'KHR' ? khrRate : undefined}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={`${id}-error`}
                />
              </div>
              <p id={`${id}-error`} aria-live="polite" class="text-sm text-red-700 empty:hidden">
                {error}
              </p>
              {currency === 'KHR' && (
                <p class="text-[0.8125rem] text-ink-600">
                  Filled in from USD at {khrRate.toLocaleString('en')}៛
                </p>
              )}
            </div>
          )
        })}
      </>
    )
  }
}
