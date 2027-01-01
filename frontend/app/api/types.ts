// Shapes returned by the FastAPI backend (app/schemas). Decimals arrive as strings.
export type Currency = 'USD' | 'KHR'
export type PaperSize = '58mm' | '80mm'
export type OrderType = 'dine_in' | 'takeaway'
export type OrderStatus = 'pending' | 'preparing' | 'ready' | 'completed' | 'cancelled'
export type KhrRoundingRule = 'none' | 'nearest_100' | 'up_100' | 'down_100'
export type CurrencyDisplay = 'symbol' | 'code'

export const PERMISSIONS = [
  'users.manage',
  'roles.manage',
  'categories.view',
  'categories.manage',
  'products.view',
  'products.manage',
  'variants.view',
  'variants.manage',
  'modifiers.view',
  'modifiers.manage',
  'customers.view',
  'customers.manage',
  'orders.create',
  'orders.view',
  'orders.update_status',
  'orders.manage',
  'orders.cancel',
  'receipts.view',
  'dashboard.view',
  'reports.view',
  'settings.manage',
  'audit_logs.view',
] as const
export type Permission = (typeof PERMISSIONS)[number]

export interface Page<T> {
  items: T[]
  total: number
  page: number
  page_size: number
}

export interface Tokens {
  access_token: string
  refresh_token: string
}

export interface CurrentUser {
  id: string
  username: string
  name: string
  email: string | null
  role: string
  permissions: string[]
}

export interface User {
  id: string
  username: string
  name: string
  email: string | null
  role: { id: string; name: string; slug: string }
  is_active: boolean
  /** The default admin. Only they can edit the account, and its role never changes. */
  is_owner: boolean
}

export interface UserInput {
  username: string
  name: string
  email: string | null
  role_id: string
  is_active: boolean
  password?: string
}

export interface Role {
  id: string
  name: string
  slug: string
  permissions: string[]
  is_system: boolean
}

export interface Category {
  id: string
  name: string
  slug: string
  description: string | null
  sort_order: number
  is_active: boolean
}

export interface CategoryInput {
  name: string
  description: string | null
  sort_order: number
  is_active: boolean
}

export interface Price {
  currency: Currency
  price: string
}

export interface Product {
  id: string
  sku: string | null
  name: string
  description: string | null
  image_url: string | null
  is_active: boolean
  created_at: string
  category: Category
  prices: Price[]
}

export interface ProductInput {
  category_id: string
  name: string
  sku?: string | null
  description: string | null
  image_url: string | null
  is_active: boolean
}

export interface Variant {
  id: string
  product_id: string
  name: string
  is_active: boolean
  prices: Price[]
}

export interface ModifierGroup {
  id: string
  name: string
  selection_type: 'single' | 'multiple'
  min_selection: number
  max_selection: number | null
  is_required: boolean
  is_active: boolean
}
export type ModifierGroupInput = Omit<ModifierGroup, 'id'>

export interface Modifier {
  id: string
  modifier_group_id: string
  name: string
  additional_price_usd: string
  additional_price_khr: string
  is_active: boolean
}
export type ModifierInput = Omit<Modifier, 'id' | 'modifier_group_id'>

export interface ProductModifierGroup extends ModifierGroup {
  modifiers: Modifier[]
}

export interface Customer {
  id: string
  name: string
  email: string | null
  phone: string | null
  notes: string | null
}
export type CustomerInput = Omit<Customer, 'id'>

export interface OrderSummary {
  id: string
  order_number: string
  customer_name: string
  order_type: OrderType
  currency: Currency
  subtotal: string
  discount_amount: string
  total_amount: string
  status: OrderStatus
  created_at: string
}

export interface OrderListItem extends OrderSummary {
  customer_id: string | null
  cashier: { id: string; name: string }
}

export interface OrderItem {
  id: string
  product_name: string
  variant_name: string | null
  /** The product's current photo. */
  image_url: string | null
  unit_price: string
  quantity: number
  subtotal: string
  notes: string | null
  modifiers: { modifier_id: string | null; modifier_name: string; additional_price: string }[]
}

export interface Order extends OrderListItem {
  notes: string | null
  items: OrderItem[]
}

export interface OrderDetail extends Order {
  status_history: {
    old_status: OrderStatus | null
    new_status: OrderStatus
    changed_by: { id: string; name: string }
    notes: string | null
    created_at: string
  }[]
}

export interface OrderInput {
  customer_type: 'walk_in' | 'named' | 'existing'
  customer_id?: string
  customer_name?: string
  order_type: OrderType
  currency: Currency
  items: {
    product_id: string
    variant_id?: string
    quantity: number
    modifier_ids: string[]
    notes?: string
  }[]
  discount_amount: string
  notes?: string
  completed: boolean
}

export interface Receipt {
  shop: { name: string | null; address: string | null; phone: string | null }
  paper_size: PaperSize
  cashier_name: string
  order: Omit<OrderSummary, 'id'> & {
    items: {
      product_name: string
      variant_name: string | null
      modifiers: { name: string; additional_price: string }[]
      quantity: number
      unit_price: string
      subtotal: string
    }[]
  }
}

export interface SalesPoint {
  /** Local time of the shop, without a time zone. */
  start: string
  order_count: Record<Currency, number>
  sales_value: Record<Currency, string>
  /** Also cancelled ones. */
  all_orders: number
  items_sold: number
}

export interface Dashboard {
  date_from: string
  date_to: string
  order_count: number
  previous_order_count: number
  today_count: number
  status_counts: Record<OrderStatus, number>
  /** Without cancelled orders. */
  items_sold: number
  previous_items_sold: number
  currencies: {
    currency: Currency
    order_count: number
    sales_value: string
    previous_sales_value: string
    previous_order_count: number
    cancelled_value: string
  }[]
  interval: 'hour' | 'day' | 'week' | 'month'
  points: SalesPoint[]
  top_products: {
    product_id: string
    name: string
    image_url: string | null
    quantity: number
    item_value: Record<Currency, string>
  }[]
  recent_orders: OrderListItem[]
}

export interface ShopSettings {
  shop_name: string | null
  shop_address: string | null
  shop_phone: string | null
  default_currency: Currency
  supported_currencies: Currency[]
  currency_display: CurrencyDisplay
  /** Riel for 1 USD. */
  khr_rate: number
  khr_rounding_rule: KhrRoundingRule
  /** Sizes (variants) and extras (modifiers). Hidden when off. */
  product_options: boolean
  receipt_paper_size: PaperSize
  order_prefix: string
  timezone: string
}
