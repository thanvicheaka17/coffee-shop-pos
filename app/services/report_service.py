from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal
from typing import Any, get_args
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.core.exceptions import unprocessable
from app.repositories.order_repository import OrderRepository
from app.repositories.report_repository import ReportRepository
from app.schemas.order_schemas import OrderFilters, OrderStatus
from app.schemas.setting_schemas import Currency
from app.services.setting_service import SettingService

CURRENCIES: tuple[str, ...] = get_args(Currency)
DEFAULT_DAYS = 7
MAX_DAYS = 731
TOP_PRODUCTS = 5
RECENT_ORDERS = 8


class ReportService:
    def __init__(self, db: Session):
        self.repository = ReportRepository(db)
        self.orders = OrderRepository(db)
        self.settings = SettingService(db)

    def dashboard(
        self, date_from: date | None, date_to: date | None, timezone: str | None = None
    ) -> dict[str, Any]:
        """Days are days of the time zone, the shop's by default. Both dates are included."""
        timezone = timezone or self.settings.get().timezone
        zone = ZoneInfo(timezone)
        now = datetime.now(UTC)
        today = now.astimezone(zone).date()
        last = date_to or max(today, date_from or today)
        first = date_from or last - timedelta(days=DEFAULT_DAYS - 1)
        days = (last - first).days + 1
        if days < 1:
            raise unprocessable("date_from cannot be after date_to")
        if days > MAX_DAYS:
            raise unprocessable(f"The period cannot be longer than {MAX_DAYS} days")

        def midnight(day: date) -> datetime:
            return datetime.combine(day, time(), zone)

        start, end = midnight(first), midnight(last + timedelta(days=1))
        totals = self.repository.by_status_and_currency(start, end)
        # A period that is still running is compared with the same part of the one before.
        before_start = midnight(first - timedelta(days=days))
        before_end = min(start, now - timedelta(days=days))
        before = self.repository.by_status_and_currency(before_start, before_end)
        status_counts = dict.fromkeys(get_args(OrderStatus), 0)
        for status, _, count, _ in totals:
            status_counts[status] += count

        interval = _interval(days)
        filters = OrderFilters(date_from=start, date_to=end)
        recent, order_count = self.orders.list(filters, offset=0, limit=RECENT_ORDERS)
        return {
            "date_from": first,
            "date_to": last,
            "order_count": order_count,
            "previous_order_count": sum(row[2] for row in before),
            "today_count": self.repository.count(
                midnight(today), midnight(today + timedelta(days=1))
            ),
            "status_counts": status_counts,
            "items_sold": self.repository.items_sold(start, end),
            "previous_items_sold": self.repository.items_sold(before_start, before_end),
            "currencies": [_sales(currency, totals, before) for currency in CURRENCIES],
            "interval": interval,
            "points": self._points(first, last, start, end, interval, timezone),
            "top_products": self._top_products(start, end),
            "recent_orders": recent,
        }

    def _points(
        self,
        first: date,
        last: date,
        start: datetime,
        end: datetime,
        interval: str,
        timezone: str,
    ) -> list[dict[str, Any]]:
        points = {
            moment: {
                "start": moment,
                "order_count": dict.fromkeys(CURRENCIES, 0),
                "sales_value": dict.fromkeys(CURRENCIES, Decimal("0.00")),
                "all_orders": 0,
                "items_sold": 0,
            }
            for moment in _moments(first, last, interval)
        }
        for moment, currency, count, value in self.repository.sales_over_time(
            start, end, interval, timezone
        ):
            points[moment]["order_count"][currency] = count
            points[moment]["sales_value"][currency] = value
        for moment, count in self.repository.orders_over_time(
            start, end, interval, timezone
        ):
            points[moment]["all_orders"] = count
        for moment, quantity in self.repository.items_over_time(
            start, end, interval, timezone
        ):
            points[moment]["items_sold"] = quantity
        return list(points.values())

    def _top_products(self, start: datetime, end: datetime) -> list[dict[str, Any]]:
        rows = self.repository.top_products(start, end, TOP_PRODUCTS)
        values = {
            product.id: dict.fromkeys(CURRENCIES, Decimal("0.00"))
            for product, _ in rows
        }
        for product_id, currency, value in self.repository.item_values(
            start, end, list(values)
        ):
            values[product_id][currency] = value
        return [
            {
                "product_id": product.id,
                "name": product.name,
                "image_url": product.image_url,
                "quantity": quantity,
                "item_value": values[product.id],
            }
            for product, quantity in rows
        ]


def _sales(currency: str, totals, before) -> dict[str, Any]:
    def add(rows, column: int, *, cancelled: bool):
        return sum(
            (
                row[column]
                for row in rows
                if row[1] == currency and (row[0] == "cancelled") == cancelled
            ),
            Decimal("0.00") if column == 3 else 0,
        )

    return {
        "currency": currency,
        "order_count": add(totals, 2, cancelled=False),
        "sales_value": add(totals, 3, cancelled=False),
        "previous_sales_value": add(before, 3, cancelled=False),
        "previous_order_count": add(before, 2, cancelled=False),
        "cancelled_value": add(totals, 3, cancelled=True),
    }


def _interval(days: int) -> str:
    """Keeps a chart of the period at about 30 bars or fewer."""
    if days == 1:
        return "hour"
    if days <= 31:
        return "day"
    return "week" if days <= 182 else "month"


def _moments(first: date, last: date, interval: str) -> list[datetime]:
    """Every start time in the period, also those without orders. Same as date_trunc."""
    if interval == "hour":
        return [datetime.combine(first, time(hour)) for hour in range(24)]
    if interval == "month":
        months = range(first.year * 12 + first.month - 1, last.year * 12 + last.month)
        return [datetime(month // 12, month % 12 + 1, 1) for month in months]
    step = 1
    if interval == "week":
        first -= timedelta(days=first.weekday())
        step = 7
    count = (last - first).days // step + 1
    return [
        datetime.combine(first + timedelta(days=step * n), time()) for n in range(count)
    ]
