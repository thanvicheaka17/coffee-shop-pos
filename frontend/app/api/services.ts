import type { ApiConnection, QueryValue, RequestOptions } from './client.ts'
import type {
  Category,
  CategoryInput,
  CurrentUser,
  Customer,
  CustomerInput,
  Dashboard,
  Modifier,
  ModifierGroup,
  ModifierGroupInput,
  ModifierInput,
  Order,
  OrderDetail,
  OrderInput,
  OrderListItem,
  OrderSummary,
  Page,
  Price,
  Product,
  ProductInput,
  ProductModifierGroup,
  Receipt,
  Role,
  ShopSettings,
  User,
  UserInput,
  Variant,
} from './types.ts'

type Query = Record<string, QueryValue>

/** Every backend endpoint the app uses, for one signed-in user. */
export function createApi(connection: ApiConnection, authId: string) {
  let call = <T>(method: string, path: string, options?: RequestOptions) =>
    connection.request<T>(authId, method, path, options)
  let get = <T>(path: string, query?: Query) => call<T>('GET', path, { query })
  let post = <T>(path: string, body: unknown) => call<T>('POST', path, { body })
  let put = <T>(path: string, body: unknown) => call<T>('PUT', path, { body })
  let id = encodeURIComponent

  // Most lists are wrapped as { success, data: page }. Roles and customer orders are not.
  let list = async <T>(path: string, query?: Query) =>
    (await get<{ data: Page<T> }>(path, query)).data

  /** All pages of a short list, such as the categories of a select box. */
  let all = async <T>(load: (query: Query) => Promise<Page<T>>, query: Query = {}) => {
    let items: T[] = []
    for (let page = 1; ; page++) {
      let result = await load({ ...query, page, page_size: 100 })
      items.push(...result.items)
      if (result.items.length === 0 || items.length >= result.total) return items
    }
  }

  let categories = (query?: Query) => list<Category>('/categories', query)
  let groups = (query?: Query) => list<ModifierGroup>('/modifier-groups', query)
  let roles = (query?: Query) => get<Page<Role>>('/roles', query)

  // One request can need them in several places, but loads them once.
  let settings: Promise<ShopSettings> | undefined

  return {
    me: () => get<CurrentUser>('/auth/me'),

    settings: {
      get: () => (settings ??= get<ShopSettings>('/settings')),
      update: (data: Partial<ShopSettings>) => {
        settings = undefined
        return put<ShopSettings>('/settings', data)
      },
      /** Sets every KHR price to the USD price times the rate. */
      updateKhrPrices: () => post<{ updated: number }>('/settings/khr-prices', {}),
    },
    categories: {
      list: categories,
      all: (query?: Query) => all(categories, query),
      create: (data: CategoryInput) => post<Category>('/categories', data),
      update: (key: string, data: CategoryInput) => put<Category>(`/categories/${id(key)}`, data),
      delete: (key: string) => call<void>('DELETE', `/categories/${id(key)}?permanent=true`),
    },
    products: {
      list: (query?: Query) => list<Product>('/products', query),
      get: (key: string) => get<Product>(`/products/${id(key)}`),
      create: (data: ProductInput) => post<Product>('/products', data),
      update: (key: string, data: ProductInput) => put<Product>(`/products/${id(key)}`, data),
      delete: (key: string) => call<void>('DELETE', `/products/${id(key)}?permanent=true`),
      setPrices: (key: string, prices: Price[]) =>
        put<Price[]>(`/products/${id(key)}/prices`, { prices }),
      variants: (key: string, query?: Query) =>
        all((page) => list<Variant>(`/products/${id(key)}/variants`, page), query),
      createVariant: (key: string, data: { name: string; is_active: boolean }) =>
        post<Variant>(`/products/${id(key)}/variants`, data),
      modifiers: (key: string, query?: Query) =>
        get<ProductModifierGroup[]>(`/products/${id(key)}/modifiers`, query),
      setModifierGroups: (key: string, group_ids: string[]) =>
        put<ProductModifierGroup[]>(`/products/${id(key)}/modifier-groups`, { group_ids }),
    },
    variants: {
      update: (key: string, data: { name: string; is_active: boolean }) =>
        put<Variant>(`/variants/${id(key)}`, data),
      setPrices: (key: string, prices: Price[]) =>
        put<Price[]>(`/variants/${id(key)}/prices`, { prices }),
    },
    modifierGroups: {
      list: groups,
      all: (query?: Query) => all(groups, query),
      create: (data: ModifierGroupInput) => post<ModifierGroup>('/modifier-groups', data),
      update: (key: string, data: ModifierGroupInput) =>
        put<ModifierGroup>(`/modifier-groups/${id(key)}`, data),
      options: (key: string) =>
        all((page) => list<Modifier>(`/modifier-groups/${id(key)}/modifiers`, page)),
      createOption: (key: string, data: ModifierInput) =>
        post<Modifier>(`/modifier-groups/${id(key)}/modifiers`, data),
    },
    modifiers: {
      update: (key: string, data: ModifierInput) => put<Modifier>(`/modifiers/${id(key)}`, data),
    },
    customers: {
      list: (query?: Query) => list<Customer>('/customers', query),
      get: (key: string) => get<Customer>(`/customers/${id(key)}`),
      create: (data: CustomerInput) => post<Customer>('/customers', data),
      update: (key: string, data: CustomerInput) => put<Customer>(`/customers/${id(key)}`, data),
      delete: (key: string) => call<void>('DELETE', `/customers/${id(key)}`),
      orders: (key: string, query?: Query) =>
        get<Page<OrderSummary>>(`/customers/${id(key)}/orders`, query),
    },
    /** The user's own unfinished order. Creating an order deletes it. */
    cart: {
      get: async () => (await get<{ data: unknown }>('/cart')).data,
      save: (data: unknown) => put<void>('/cart', { data }),
      delete: () => call<void>('DELETE', '/cart'),
    },
    orders: {
      list: (query?: Query) => list<OrderListItem>('/orders', query),
      all: (query?: Query) =>
        all<OrderListItem>((page) => list<OrderListItem>('/orders', page), query),
      get: (key: string) => get<OrderDetail>(`/orders/${id(key)}`),
      create: (body: OrderInput, idempotencyKey: string) =>
        call<Order>('POST', '/orders', { body, headers: { 'Idempotency-Key': idempotencyKey } }),
      setStatus: (key: string, status: string) =>
        call<OrderDetail>('PATCH', `/orders/${id(key)}/status`, { body: { status } }),
      cancel: (key: string, reason: string) =>
        post<OrderDetail>(`/orders/${id(key)}/cancel`, { reason }),
      receipt: (key: string) => get<Receipt>(`/orders/${id(key)}/receipt`),
    },
    reports: {
      dashboard: (query: Query) => get<Dashboard>('/reports/dashboard', query),
    },
    users: {
      list: (query?: Query) => list<User>('/users', query),
      get: (key: string) => get<User>(`/users/${id(key)}`),
      create: (data: UserInput) => post<User>('/users', data),
      update: (key: string, data: UserInput) => put<User>(`/users/${id(key)}`, data),
    },
    roles: {
      all: () => all(roles),
      create: (data: { name: string; slug: string; permissions: string[] }) =>
        post<Role>('/roles', data),
      update: (key: string, data: { name: string; permissions: string[] }) =>
        put<Role>(`/roles/${id(key)}`, data),
      delete: (key: string) => call<void>('DELETE', `/roles/${id(key)}`),
    },
  }
}

export type Api = ReturnType<typeof createApi>
