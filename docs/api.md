# Coffee Shop POS: API guide

How the API behaves and which permissions it needs. The full list of fields is in the interactive docs at
http://localhost:5000/docs. Addresses here use the default `APP_PORT`. To set up the app, see the
[README](../README.md).

## Authentication

| Method | Endpoint | Purpose |
|---|---|---|
| POST | `/api/auth/login` | Log in and get an access token and a refresh token |
| POST | `/api/auth/refresh` | Get a new pair of tokens. Needs the refresh token as the bearer token, no body |
| POST | `/api/auth/logout` | End the current session. Needs the access token, no body |
| GET | `/api/auth/me` | Current user, with role and permissions |

Log in with a username and password. The first admin's username is the value of
`DEFAULT_ADMIN_EMAIL`:

```bash
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username": "YOUR_ADMIN_EMAIL", "password": "YOUR_ADMIN_PASSWORD"}'
```

Send the access token with every protected request:

```text
Authorization: Bearer ACCESS_TOKEN
```

`/api/auth/refresh` is the exception: send the **refresh token** in that header instead.

In the interactive docs, click **Authorize** and paste the access token without the word `Bearer`. To
try `/api/auth/refresh` there, paste the refresh token instead, then switch to the new access token.

Notes for client developers:

- A refresh token works once. Using an old one again ends the session, so send only one refresh
  request at a time.
- Logout ends only the current session and blocks both of its tokens at once. Other devices stay
  logged in. If the access token has already expired, refresh first and then log out.

## Users and roles

| Method | Endpoint | Purpose |
|---|---|---|
| GET, POST | `/api/users` | List or create users |
| GET, PUT, DELETE | `/api/users/{id}` | View, update or deactivate a user |
| GET, POST | `/api/customers` | List, search (`?query=`) or create customers |
| GET, PUT, DELETE | `/api/customers/{id}` | View, update or permanently delete a customer |
| GET | `/api/customers/{id}/orders` | A customer's orders, newest first |
| GET, POST | `/api/roles` | List or create roles |
| PUT, DELETE | `/api/roles/{id}` | Update or delete a role |

These need the `users.manage` or `roles.manage` permission.

- Lists are paginated with `?page=1&page_size=20` (100 per page at most).
- `PUT` replaces every field, so send them all. Only a user's `password` can be left out.
- `DELETE` deactivates a user. The account is kept, because orders refer to it.
- Changing a password or deactivating a user ends all of that user's sessions.
- The default admin (the one the seeder creates) is the only one who can edit their own account. Nobody,
  including themselves, can change its role or deactivate it. If its password is forgotten, run
  `python -m app.reset_owner_password` on the server.
- The last active admin cannot be deactivated or moved to another role, and the `admin` role cannot
  be changed.
- Deleting a role is permanent. The `admin` and `cashier` roles, and roles still assigned to users
  (including inactive ones), cannot be deleted.
- Nobody can grant permissions they do not have, or change or
  delete a user or role that has more access than their own.

## Categories and products

| Method | Endpoint | Purpose |
|---|---|---|
| GET, POST | `/api/categories` | List, search (`?query=`) or create categories |
| GET, PUT, DELETE | `/api/categories/{id}` | View, update, deactivate or delete a category |
| GET, POST | `/api/products` | List, search (`?query=`), filter (`?category_id=`), sort (`?sort=newest`) or create products |
| GET, PUT, DELETE | `/api/products/{id}` | View, update, deactivate or delete a product |
| GET, PUT | `/api/products/{id}/prices` | View or replace the USD and KHR prices |

Reading needs `categories.view` or `products.view`. Changes need `categories.manage` or
`products.manage`.

- Users without the `manage` permission only see active items. A product in an inactive category is
  hidden from them too. Managers see everything and can filter with `?is_active=true`.
- `PUT` on a category or product keeps the fields you leave out.
- `DELETE` deactivates. Send `{"is_active": true}` with `PUT` to undo it.
- `DELETE ?permanent=true` deletes for good. It returns `409` for a product that is in an order, and
  for a category that still has products.
- A slug or SKU is generated from the name when you leave it out. A duplicate returns 409.
- `PUT` on prices replaces the whole list, so a currency you leave out loses its price:
  `{"prices": [{"currency": "USD", "price": "2.50"}, {"currency": "KHR", "price": "10000"}]}`

## Variants

| Method | Endpoint | Purpose |
|---|---|---|
| GET, POST | `/api/products/{id}/variants` | List or create variants such as Small or Large |
| PUT, DELETE | `/api/variants/{id}` | Update or deactivate a variant |
| PUT | `/api/variants/{id}/prices` | Replace the USD and KHR prices of a variant |

Reading needs `variants.view` and `products.view`. Changes need `variants.manage`.

- Only users with `variants.manage` see inactive variants. They can hide them with
  `?is_active=true`.
- Variants are listed in the order they were created.
- `PUT` keeps the fields you leave out. `DELETE` deactivates.
- Prices work like product prices, but the two are independent: changing one never changes the other.

## Modifiers

| Method | Endpoint | Purpose |
|---|---|---|
| GET, POST | `/api/modifier-groups` | List, search (`?query=`) or create groups such as Sugar Level |
| PUT, DELETE | `/api/modifier-groups/{id}` | Update or deactivate a group |
| GET, POST | `/api/modifier-groups/{id}/modifiers` | List or create the options of a group |
| PUT, DELETE | `/api/modifiers/{id}` | Update or deactivate an option |
| GET | `/api/products/{id}/modifiers` | A product's groups with their options |
| PUT | `/api/products/{id}/modifier-groups` | Replace a product's groups: `{"group_ids": []}` |

Reading needs `modifiers.view`, changes need `modifiers.manage`. The two product endpoints also need
`products.view` or `products.manage`.

- Only users with `modifiers.manage` see inactive groups and options. They can hide them with
  `?is_active=true`.
- `PUT` on a group or option keeps the fields you leave out. `DELETE` deactivates.
- `single` groups allow one choice. `multiple` groups allow up to `max_selection`, or any number when
  it is null.
- A required group needs `min_selection` of at least 1. In an optional group, `min_selection` only
  applies once something is selected.
- The order of `group_ids` is the display order.

## Orders

| Method | Endpoint | Permission | Purpose |
|---|---|---|---|
| GET | `/api/orders` | `orders.view` | List, search and filter orders, newest first |
| POST | `/api/orders` | `orders.create` | Create an order, and delete your saved cart |
| GET, PUT, DELETE | `/api/cart` | `orders.create` | Your own unfinished order in the POS, one per user |
| GET | `/api/orders/{id}` | `orders.view` | Items, totals and status history |
| PATCH | `/api/orders/{id}/status` | `orders.update_status` | Move to the next status |
| POST | `/api/orders/{id}/cancel` | `orders.cancel` | Cancel: `{"reason": "Customer left"}` |

### Receipts

`GET /api/orders/{id}/receipt` returns the data to print a receipt. It needs `receipts.view`.

- Item names and prices are those saved with the order, so later catalog changes do not show.
- The shop's name, address and phone, and `paper_size` (`58mm` or `80mm`), come from the settings
  `shop_name`, `shop_address`, `shop_phone` and `receipt_paper_size`. The shop details are null
  until set.
- If `total_amount` differs from subtotal minus discount, the difference is the KHR rounding.
- `status` is the order status. Use it to mark the receipt of a cancelled order.

### Dashboard

`GET /api/reports/dashboard?date_from=2026-01-01&date_to=2026-01-31` returns order counts, order totals
per currency, sales over time, top products and recent orders. It needs `dashboard.view` and
`orders.view`.

The WebSocket `/api/ws/dashboard` needs the same permissions, with the access token in the
`Authorization` header. It sends `{"type": "orders_changed"}` when an order is created or its status
changes; load the report again then. PostgreSQL passes the news on (`LISTEN`/`NOTIFY`), so it works
with more than one API process. Browsers connect through the frontend: see `frontend/app/live.ts`.

`/api/ws/pos` works the same way for the POS and needs `orders.create` and `products.view`. It sends
`{"type": "menu_changed"}` when a product, category, variant, modifier, price or setting changes, and
`{"type": "customers_changed"}` for customers. Database triggers announce these (migration 0008).

- Dates are days in the `timezone` of the request (such as `&timezone=Asia/Phnom_Penh`), or else the
  shop's time zone. Both are included. The default is the last 7 days.
- `points` are hours for one day, then days, weeks (over 31 days) or months (over 182 days).
- Cancelled orders are left out of sales and shown as `cancelled_value`. USD and KHR are never added
  together. The totals do not say that a payment was collected.

### Listing

- `?query=` searches the order number and customer name.
- Filters: `status`, `order_type`, `currency`, `cashier_id`, `customer_id`, `date_from`, `date_to`.
- Dates need a time zone, for example `2026-01-31T00:00:00Z`. Write a `+` in a URL as `%2B`.
  `date_from` is included, `date_to` is not.

### Status

`pending` → `preparing` → `ready` → `completed`. Steps cannot be skipped or undone; that returns 409.
An order created with `"completed": true` starts as `completed`. The POS does this at checkout.
An order can be cancelled until it is completed. By default only admins can cancel.

### Creating

```json
{
  "customer_type": "walk_in",
  "order_type": "takeaway",
  "currency": "USD",
  "items": [
    {
      "product_id": "PRODUCT_UUID",
      "variant_id": "VARIANT_UUID",
      "quantity": 2,
      "modifier_ids": ["MODIFIER_UUID"],
      "notes": "Less ice"
    }
  ],
  "discount_amount": "0.00"
}
```

- `customer_type` is `walk_in` (default), `named` with a `customer_name`, or `existing` with a
  `customer_id`.
- Prices are always read from the database. A price sent by the client is rejected.
- An item with a variant uses the variant's price. If a price is missing in the order's currency, the
  order is rejected: neither the product's price nor an exchange rate is used instead.
- Send a new `Idempotency-Key` header for each order and repeat it on a retry. The retry returns the
  first order instead of creating another. The same key with a different order returns 409.
- Order numbers are unique, but rejected orders can leave gaps.

## Settings

| Method | Endpoint | Purpose |
|---|---|---|
| GET, PUT | `/api/settings` | View all settings, or change some: `{"shop_name": "Kafe"}` |
| GET, PUT | `/api/settings/{key}` | View or change one setting: `{"value": "Kafe"}` |

Every signed-in user can read settings. Changes need `settings.manage`.

| Setting | Default | Values |
|---|---|---|
| `shop_name`, `shop_address`, `shop_phone` | null | Text shown on receipts |
| `default_currency` | `USD` | One of `supported_currencies` |
| `supported_currencies` | `["USD", "KHR"]` | New orders in another currency are rejected |
| `currency_display` | `symbol` | `symbol` or `code`. For the frontend |
| `khr_rate` | `4000` | Riel for 1 USD, 1 to 100000. Used to work out KHR prices |
| `khr_rounding_rule` | `none` | `none`, `nearest_100`, `up_100` or `down_100` |
| `product_options` | `true` | `false` hides variants and modifiers in the frontend, and orders no longer need required modifiers. Nothing is deleted |
| `receipt_paper_size` | `80mm` | `58mm` or `80mm` |
| `order_prefix` | `ORD` | 1 to 10 capital letters or digits. The Unix time follows it: `ORD-1798787602` |
| `timezone` | `Asia/Phnom_Penh` | A time zone name |

Products keep a USD and a KHR price, and changing `khr_rate` alone changes neither.
`POST /api/settings/khr-prices` sets every KHR price of products, variants and modifiers to USD price
x rate, rounded to 100 riel. It also needs `products.manage` and `modifiers.manage`.

KHR rounding applies once, to the final total when an order is created. The rounded total is saved, so
every screen and receipt shows the same amount. Existing orders never change.

## Permissions

Permission names and the default list for each role are in
[app/permissions/definitions.py](../app/permissions/definitions.py). Protect an endpoint with
`require_permission`:

```python
from typing import Annotated

from fastapi import Depends

from app.core.dependencies import require_permission
from app.models import User
from app.permissions.definitions import Permission


@router.post("/products")
def create_product(
    user: Annotated[User, Depends(require_permission(Permission.PRODUCTS_MANAGE))],
): ...
```

A missing or invalid token returns 401. A valid user without the permission gets 403.
