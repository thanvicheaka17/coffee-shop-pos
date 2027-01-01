import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, Field

from app.schemas.order_schemas import OrderListItem
from app.schemas.setting_schemas import Currency

Interval = Literal["hour", "day", "week", "month"]


class CurrencySales(BaseModel):
    """Order totals in one currency. Not confirmed as collected."""

    currency: Currency
    order_count: Annotated[int, Field(description="Without cancelled orders")]
    sales_value: Annotated[Decimal, Field(description="Without cancelled orders")]
    previous_sales_value: Annotated[
        Decimal,
        Field(
            description="The same for the equally long period just before. While the period is still "
            "running, only up to the same moment, so that half a day is not compared with a whole one"
        ),
    ]
    previous_order_count: int
    cancelled_value: Decimal


class SalesPoint(BaseModel):
    start: Annotated[
        datetime, Field(description="Local time of the shop, without time zone")
    ]
    order_count: dict[Currency, int]
    sales_value: dict[Currency, Decimal]
    all_orders: Annotated[int, Field(description="Also cancelled orders")]
    items_sold: int


class TopProduct(BaseModel):
    product_id: uuid.UUID
    name: str
    image_url: str | None
    quantity: int
    item_value: Annotated[
        dict[Currency, Decimal],
        Field(description="Before order discounts, by currency"),
    ]


class DashboardResponse(BaseModel):
    date_from: date
    date_to: date
    order_count: Annotated[
        int, Field(description="Every order of the period, also cancelled")
    ]
    previous_order_count: int
    today_count: Annotated[
        int, Field(description="Orders of today, whatever the period is")
    ]
    status_counts: dict[str, int]
    items_sold: Annotated[int, Field(description="Without cancelled orders")]
    previous_items_sold: int
    currencies: list[CurrencySales]
    interval: Interval
    points: list[SalesPoint]
    top_products: list[TopProduct]
    recent_orders: list[OrderListItem]
