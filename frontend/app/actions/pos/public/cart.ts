import type {
  Currency,
  KhrRoundingRule,
  Modifier,
  OrderInput,
  Product,
  ProductModifierGroup,
  Variant,
} from '../../../api/types.ts'
import { parseMoney, priceIn, roundTotal, toDecimal } from '../../../ui/public/money.ts'

export interface ProductOptions {
  product: Product
  variants: Variant[]
  /** The shop does not sell sizes and extras. */
  optionsOff?: boolean
  groups: ProductModifierGroup[]
}

export interface CartLine {
  key: string
  product: Product
  variant: Variant | null
  modifiers: Modifier[]
  quantity: number
  notes: string
  /** The product has variants or modifiers to choose from. */
  hasOptions?: boolean
  /** Set when a refresh finds that the item can no longer be ordered as chosen. */
  problem?: string
}

export type Customer =
  | { type: 'walk_in' }
  | { type: 'named'; name: string }
  | { type: 'existing'; id: string; name: string }

export const MAX_QUANTITY = 10_000

export function modifierPrice(modifier: Modifier, currency: Currency): bigint {
  return (
    parseMoney(
      currency === 'USD' ? modifier.additional_price_usd : modifier.additional_price_khr,
    ) ?? 0n
  )
}

/** Null when no price is set in this currency. A variant never falls back to the product price. */
export function unitPrice(
  line: Pick<CartLine, 'product' | 'variant' | 'modifiers'>,
  currency: Currency,
): bigint | null {
  let base = priceIn((line.variant ?? line.product).prices, currency)
  if (base === null) return null
  return line.modifiers.reduce((sum, modifier) => sum + modifierPrice(modifier, currency), base)
}

/** The first rule the selection breaks. Same rules as the backend. */
export function checkSelection(
  groups: ProductModifierGroup[],
  selected: ReadonlySet<string>,
): string | null {
  for (let group of groups) {
    let count = group.modifiers.filter((modifier) => selected.has(modifier.id)).length
    let max = group.selection_type === 'single' ? 1 : group.max_selection
    if (group.is_required && count === 0) return `Choose an option for ${group.name}.`
    if (count > 0 && count < group.min_selection) {
      return `Choose at least ${group.min_selection} for ${group.name}.`
    }
    if (max !== null && count > max) return `Choose at most ${max} for ${group.name}.`
  }
  return null
}

const USUAL = /\b(normal|regular|standard|default)\b/i

/**
 * What one tap on a product adds: its own price, or else the cheapest variant, and only the
 * required modifiers. Those are the cheapest ones, and of equal prices the one named "normal".
 */
export function defaultLine(options: ProductOptions, currency: Currency): CartLine {
  let { product, variants, groups } = options
  let variant: Variant | null = null
  if (priceIn(product.prices, currency) === null) {
    let lowest: bigint | null = null
    for (let item of variants) {
      let price = priceIn(item.prices, currency)
      if (price === null || (lowest !== null && price >= lowest)) continue
      variant = item
      lowest = price
    }
  }
  let modifiers = groups
    .filter((group) => group.is_required)
    .flatMap((group) =>
      [...group.modifiers]
        .sort(
          (a, b) =>
            Number(modifierPrice(a, currency) - modifierPrice(b, currency)) ||
            Number(USUAL.test(b.name)) - Number(USUAL.test(a.name)),
        )
        .slice(0, Math.max(1, group.min_selection)),
    )
  return {
    key: crypto.randomUUID(),
    product,
    variant,
    modifiers,
    quantity: 1,
    notes: '',
    hasOptions: variants.length > 0 || groups.length > 0,
  }
}

/** Adds one item. The same item without notes only counts up. */
export function addLine(lines: CartLine[], line: CartLine): CartLine[] {
  let identity = (item: CartLine) =>
    [item.product.id, item.variant?.id, ...item.modifiers.map(({ id }) => id).sort()].join()
  let same = lines.find(
    (item) => !item.notes && !line.notes && !item.problem && identity(item) === identity(line),
  )
  if (!same) return [...lines, line]
  return setQuantity(lines, same.key, same.quantity + line.quantity)
}

export function setQuantity(lines: CartLine[], key: string, quantity: number): CartLine[] {
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > MAX_QUANTITY) return lines
  return lines.map((line) => (line.key === key ? { ...line, quantity } : line))
}

/** Puts current names and prices from the API into a line. Null: the product is gone. */
export function refreshLine(line: CartLine, options: ProductOptions | null): CartLine {
  let problem = 'No longer available. Remove this item.'
  if (!options) return { ...line, problem }
  // The shop turned sizes and extras off. A size had its own price, so it cannot just be dropped.
  if (options.optionsOff && !line.variant) {
    return {
      ...line,
      product: options.product,
      modifiers: [],
      hasOptions: false,
      problem: undefined,
    }
  }
  let variant = line.variant && options.variants.find(({ id }) => id === line.variant?.id)
  if (variant === undefined) return { ...line, problem }
  let current = options.groups.flatMap((group) => group.modifiers)
  let modifiers: Modifier[] = []
  for (let modifier of line.modifiers) {
    let found = current.find(({ id }) => id === modifier.id)
    if (!found) return { ...line, problem }
    modifiers.push(found)
  }
  return {
    ...line,
    product: options.product,
    variant,
    modifiers,
    hasOptions: options.variants.length > 0 || options.groups.length > 0,
    problem: undefined,
  }
}

/** A preview. The backend calculates the real totals. `error` says why it cannot be ordered yet. */
export function summarize(
  lines: CartLine[],
  currency: Currency,
  discountText: string,
  rule: KhrRoundingRule,
) {
  let error: string | null = lines.length === 0 ? 'The cart is empty.' : null
  let subtotal = 0n
  for (let line of lines) {
    let price = unitPrice(line, currency)
    if (line.problem) error ??= `${line.product.name}: ${line.problem}`
    if (price === null) error ??= `${line.product.name} has no ${currency} price. Remove it.`
    else subtotal += price * BigInt(line.quantity)
  }
  let discount = discountText.trim() ? parseMoney(discountText) : 0n
  if (discount === null) error ??= 'The discount must be an amount of 0 or more.'
  else if (discount > subtotal) error ??= 'The discount cannot be more than the subtotal.'
  let rest = subtotal - (discount ?? 0n)
  return {
    subtotal,
    discount: discount ?? 0n,
    total: rest > 0n ? roundTotal(rest, currency, rule) : 0n,
    error,
  }
}

export function buildOrder(order: {
  lines: CartLine[]
  customer: Customer
  orderType: OrderInput['order_type']
  currency: Currency
  discount: bigint
  notes: string
}): OrderInput {
  let { customer, notes } = order
  return {
    customer_type: customer.type,
    ...(customer.type === 'existing' && { customer_id: customer.id }),
    ...(customer.type === 'named' && { customer_name: customer.name.trim() }),
    order_type: order.orderType,
    currency: order.currency,
    items: order.lines.map((line) => ({
      product_id: line.product.id,
      ...(line.variant && { variant_id: line.variant.id }),
      quantity: line.quantity,
      modifier_ids: line.modifiers.map((modifier) => modifier.id),
      ...(line.notes.trim() && { notes: line.notes.trim() }),
    })),
    discount_amount: toDecimal(order.discount),
    // Paid and handed over at the counter, so there are no further steps.
    completed: true,
    ...(notes.trim() && { notes: notes.trim() }),
  }
}
