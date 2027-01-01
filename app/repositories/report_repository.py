from collections.abc import Sequence
from datetime import datetime
from typing import Any

from sqlalchemy import Row, func, select
from sqlalchemy.orm import Session

from app.models.order import Order, OrderItem
from app.models.product import Product

# Cancelled orders never count as sales.
IS_SALE = Order.status != "cancelled"


class ReportRepository:
    """Totals of the orders created from `start` up to, but not including, `end`."""

    def __init__(self, db: Session):
        self.db = db

    def count(self, start: datetime, end: datetime) -> int:
        return (
            self.db.scalar(select(func.count(Order.id)).where(*_between(start, end)))
            or 0
        )

    def by_status_and_currency(
        self, start: datetime, end: datetime
    ) -> Sequence[Row[Any]]:
        """Rows of status, currency, number of orders and their total."""
        return self.db.execute(
            select(
                Order.status, Order.currency, func.count(), func.sum(Order.total_amount)
            )
            .where(*_between(start, end))
            .group_by(Order.status, Order.currency)
        ).all()

    def items_sold(self, start: datetime, end: datetime) -> int:
        return (
            self.db.scalar(
                select(func.sum(OrderItem.quantity))
                .join(Order, Order.id == OrderItem.order_id)
                .where(*_between(start, end), IS_SALE)
            )
            or 0
        )

    def sales_over_time(
        self, start: datetime, end: datetime, interval: str, timezone: str
    ) -> Sequence[Row[Any]]:
        """Rows of local start time, currency, number of orders and their total."""
        local_time = func.timezone(timezone, Order.created_at)
        bucket = func.date_trunc(interval, local_time).label("bucket")
        return self.db.execute(
            select(bucket, Order.currency, func.count(), func.sum(Order.total_amount))
            .where(*_between(start, end), IS_SALE)
            .group_by("bucket", Order.currency)
        ).all()

    def orders_over_time(
        self, start: datetime, end: datetime, interval: str, timezone: str
    ) -> Sequence[Row[Any]]:
        """Rows of local start time and number of orders, also cancelled ones."""
        bucket = func.date_trunc(
            interval, func.timezone(timezone, Order.created_at)
        ).label("bucket")
        return self.db.execute(
            select(bucket, func.count()).where(*_between(start, end)).group_by("bucket")
        ).all()

    def items_over_time(
        self, start: datetime, end: datetime, interval: str, timezone: str
    ) -> Sequence[Row[Any]]:
        """Rows of local start time and number of items sold."""
        bucket = func.date_trunc(
            interval, func.timezone(timezone, Order.created_at)
        ).label("bucket")
        return self.db.execute(
            select(bucket, func.sum(OrderItem.quantity))
            .join(Order, Order.id == OrderItem.order_id)
            .where(*_between(start, end), IS_SALE)
            .group_by("bucket")
        ).all()

    def top_products(
        self, start: datetime, end: datetime, limit: int
    ) -> Sequence[Row[Any]]:
        """The products sold most often: product and quantity."""
        quantity = func.sum(OrderItem.quantity)
        return self.db.execute(
            select(Product, quantity)
            .join(OrderItem, OrderItem.product_id == Product.id)
            .join(Order, Order.id == OrderItem.order_id)
            .where(*_between(start, end), IS_SALE)
            .group_by(Product.id)
            .order_by(quantity.desc(), Product.name, Product.id)
            .limit(limit)
        ).all()

    def item_values(
        self, start: datetime, end: datetime, product_ids: list
    ) -> Sequence[Row[Any]]:
        """Rows of product id, currency and item value."""
        return self.db.execute(
            select(OrderItem.product_id, Order.currency, func.sum(OrderItem.subtotal))
            .join(Order, Order.id == OrderItem.order_id)
            .where(
                *_between(start, end), IS_SALE, OrderItem.product_id.in_(product_ids)
            )
            .group_by(OrderItem.product_id, Order.currency)
        ).all()


def _between(start: datetime, end: datetime):
    return Order.created_at >= start, Order.created_at < end
