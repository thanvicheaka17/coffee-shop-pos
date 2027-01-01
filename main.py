from fastapi import FastAPI

from app.api.router import router as api_router
from app.core.config import get_settings
from app.core.live import lifespan

show_docs = get_settings().app_env == "development"

app = FastAPI(
    title="Coffee Shop POS API",
    description="""
Backend API for a single-location coffee shop point of sale.

The API is the source of truth for staff login, permissions, catalog data,
order totals, receipts, and reports. Prices, discounts, and access checks
are enforced here, not in the frontend.

## Authentication

1. Call `/api/auth/login` and store both tokens.
2. Send the access token on protected requests:
   `Authorization: Bearer ACCESS_TOKEN`
3. When the access token expires, call `/api/auth/refresh` with the
   **refresh token** in the Authorization header.
4. Call `/api/auth/logout` with the access token to end the session.

Refresh tokens rotate on every use. Reusing an old refresh token ends
that session. Logout revokes both tokens for the current session only.

In these docs, open **Authorize** and paste each token into its own box:
`AccessToken` for normal requests, `RefreshToken` for refresh.

## Roles

- **Admin:** full access, including users, roles, catalog, customers,
  orders, reports, settings, and audit logs.
- **Cashier:** view the active catalog, create and view orders, update
  allowed order statuses, and retrieve receipt data.

A missing or invalid token returns `401`. A signed-in user without the
required permission returns `403`.

## Planned POS capabilities

Once the remaining endpoints are published, staff will be able to manage
customers, categories, products, USD and KHR prices, variants, and
modifiers; create dine-in and takeaway orders; update order status; print
receipt data; and view dashboard reports.

Order rules for this phase:

- Walk-in customers are the default. A registered customer is optional.
- One order uses one currency: `USD` or `KHR`.
- The backend calculates every total from stored prices.
- Product, variant, modifier, and customer names are snapshotted on the
  order so later catalog edits do not change history.
- Payment processing, inventory, recipes, expenses, and cash-register
  handling are outside this phase. The system stores order totals only.
""".strip(),
    version="0.1.0",
    docs_url="/docs" if show_docs else None,
    redoc_url="/redoc" if show_docs else None,
    # Both pages read this file, and it lists every endpoint.
    openapi_url="/openapi.json" if show_docs else None,
    lifespan=lifespan,
)

app.include_router(api_router)

if __name__ == "__main__":
    import uvicorn

    uvicorn.run("main:app", host="0.0.0.0", port=8101, reload=True)
