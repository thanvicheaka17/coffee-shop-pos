import { on, ref, type Handle } from 'remix/component'

import type { Currency } from '../../../api/types.ts'
import { priceIn } from '../../../ui/public/money.ts'
import {
  checkSelection,
  modifierPrice,
  unitPrice,
  type CartLine,
  type ProductOptions,
} from './cart.ts'

/** Change the variant and modifiers of an item in the cart. */
export function OptionsDialog(
  handle: Handle<{
    line: CartLine
    options: ProductOptions
    currency: Currency
    /** Shows an amount of `currency`. */
    money: (amount: bigint) => string
    onSave: (line: CartLine) => void
    onClose: () => void
  }>,
) {
  let variantId = handle.props.line.variant?.id ?? ''
  let selected = new Set(handle.props.line.modifiers.map((modifier) => modifier.id))
  let error: string | null = null

  return () => {
    let { options, currency, money, onSave, onClose } = handle.props
    let { product, variants, groups } = options
    let basePrice = priceIn(product.prices, currency)
    let choices = [
      // Without a variant, the product's own price applies.
      ...(basePrice === null ? [] : [{ id: '', name: 'Regular', price: basePrice }]),
      ...variants.map(({ id, name, prices }) => ({ id, name, price: priceIn(prices, currency) })),
    ]
    let line: CartLine = {
      ...handle.props.line,
      product,
      variant: variants.find((variant) => variant.id === variantId) ?? null,
      modifiers: groups
        .flatMap((group) => group.modifiers)
        .filter((modifier) => selected.has(modifier.id)),
      problem: undefined,
    }
    let price = unitPrice(line, currency)
    let row =
      'mt-2 flex min-h-12 cursor-pointer items-center gap-3 rounded-xl px-4 text-sm font-medium ring-1 ring-ink-200 transition-colors hover:ring-ink-500 has-checked:bg-brand-50 has-checked:ring-2 has-checked:ring-brand-700 has-disabled:cursor-not-allowed has-disabled:text-ink-500 has-disabled:hover:ring-ink-200'

    return (
      <dialog
        aria-label={`Options for ${product.name}`}
        class="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-3xl p-6 pb-0 backdrop:bg-black/50"
        mix={[ref((node) => (node as HTMLDialogElement).showModal()), on('close', () => onClose())]}
      >
        <form
          class="grid gap-6"
          mix={on('submit', (event) => {
            event.preventDefault()
            error = checkSelection(groups, selected)
            if (!error && price === null) error = `No ${currency} price is set.`
            if (error) return void handle.update()
            onSave(line)
          })}
        >
          <h2 class="text-xl">{product.name}</h2>
          {variants.length > 0 && (
            <fieldset>
              <legend class="text-sm font-bold">
                Variant <span class="font-normal text-ink-600">(required)</span>
              </legend>
              {choices.map((choice) => (
                <label key={choice.id} class={row}>
                  <input
                    type="radio"
                    class="size-5 accent-brand-700"
                    name="variant"
                    value={choice.id}
                    checked={variantId === choice.id}
                    disabled={choice.price === null}
                    mix={on('change', () => {
                      variantId = choice.id
                      error = null
                      handle.update()
                    })}
                  />
                  <span class="flex-1">{choice.name}</span>
                  <span class="text-ink-600 tabular-nums">
                    {choice.price === null
                      ? `Not available in ${currency}`
                      : money(choice.price)}
                  </span>
                </label>
              ))}
            </fieldset>
          )}
          {groups.map((group) => {
            let single = group.selection_type === 'single'
            let limit =
              single || group.max_selection === null ? '' : `, at most ${group.max_selection}`
            return (
              <fieldset key={group.id}>
                <legend class="text-sm font-bold">
                  {group.name}{' '}
                  <span class="font-normal text-ink-600">
                    ({group.is_required ? 'required' : 'optional'}
                    {limit})
                  </span>
                </legend>
                {group.modifiers.map((modifier) => (
                  <label key={modifier.id} class={row}>
                    {/* Checkboxes also for single groups, so an optional choice can be undone. */}
                    <input
                      type="checkbox"
                      class="size-5 accent-brand-700"
                      checked={selected.has(modifier.id)}
                      mix={on('change', (event) => {
                        if (event.currentTarget.checked) {
                          if (single) for (let { id } of group.modifiers) selected.delete(id)
                          selected.add(modifier.id)
                        } else {
                          selected.delete(modifier.id)
                        }
                        error = null
                        handle.update()
                      })}
                    />
                    <span class="flex-1">{modifier.name}</span>
                    <span class="text-ink-600 tabular-nums">
                      {modifierPrice(modifier, currency) > 0n &&
                        `+${money(modifierPrice(modifier, currency))}`}
                    </span>
                  </label>
                ))}
              </fieldset>
            )
          })}
          {error && (
            <p role="alert" class="text-sm text-red-700">
              {error}
            </p>
          )}
          <div class="sticky bottom-0 -mx-6 grid grid-cols-[auto_1fr] gap-2 border-t border-ink-200 bg-white px-6 py-4">
            <button class="btn" type="button" mix={on('click', () => onClose())}>
              Cancel
            </button>
            <button class="btn btn-primary min-h-12 text-base" type="submit">
              Save{price === null ? '' : ` ${money(price)}`}
            </button>
          </div>
        </form>
      </dialog>
    )
  }
}
