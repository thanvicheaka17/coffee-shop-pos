"""Sample orders, to see the dashboard and reports with data. Not for a real shop.

python -m app.seeders.demo_orders              add orders for the last 90 days
python -m app.seeders.demo_orders --days 30    another number of days
python -m app.seeders.demo_orders --delete     remove all of them again

Their numbers start with DEMO-, so they never mix with real orders or use up real numbers.
"""

import argparse
import random
from datetime import UTC, datetime, time, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.core.live import announce_order_change
from app.models import (
    Customer,
    Order,
    OrderItem,
    OrderStatusHistory,
    Product,
    ProductPrice,
    User,
)
from app.services.order_service import WALK_IN_NAME
from app.services.setting_service import SettingService

PREFIX = "DEMO-"
IS_DEMO = Order.order_number.startswith(PREFIX)
DAYS = 90
MAX_DAYS = 730
# How busy each hour is, from 7:00 to 20:00: most people come in the morning and after lunch.
HOURS = dict(
    zip(range(7, 21), (6, 10, 9, 6, 5, 6, 7, 6, 5, 4, 4, 3, 2, 1), strict=True)
)


def add_demo_orders(
    session: Session, days: int = DAYS, now: datetime | None = None
) -> int:
    """Returns how many orders were added. Nothing later than now is created."""
    if session.scalar(select(func.count(Order.id)).where(IS_DEMO)):
        raise SystemExit(
            "There are demo orders already. Remove them first with --delete."
        )
    products = session.execute(
        select(Product, ProductPrice.price)
        .join(ProductPrice, ProductPrice.product_id == Product.id)
        .where(
            Product.is_active,
            ProductPrice.currency == "USD",
            ProductPrice.variant_id.is_(None),
        )
        .order_by(Product.name)
    ).all()
    cashiers = session.scalars(select(User.id).where(User.is_active)).all()
    if not products or not cashiers:
        raise SystemExit(
            "Products with a USD price and a user are needed: python -m app.seeders"
        )
    customers = session.scalars(select(Customer)).all()
    # Some products sell far better than others.
    popularity = [random.uniform(0.2, 1) ** 2 for _ in products]

    zone = ZoneInfo(SettingService(session).get().timezone)
    now = now or datetime.now(UTC)
    today = now.astimezone(zone).date()
    moments = []
    for age in range(days):
        day = today - timedelta(days=age)
        # Slowly growing sales, and busier weekends.
        busy = 22 * (1 - 0.4 * age / days) * (1.35 if day.weekday() >= 5 else 1)
        for _ in range(max(1, round(random.gauss(busy, 4)))):
            [hour] = random.choices(list(HOURS), list(HOURS.values()))
            clock = time(hour, random.randrange(60), random.randrange(60))
            moments.append(datetime.combine(day, clock, zone))
    moments = sorted(moment for moment in moments if moment <= now)

    for number, moment in enumerate(moments, start=1):
        session.add(
            _order(
                f"{PREFIX}{number:06d}",
                moment,
                products,
                popularity,
                cashiers,
                customers,
            )
        )
    announce_order_change(session)
    return len(moments)


def _order(number, moment, products, popularity, cashiers, customers) -> Order:
    chosen = dict(
        random.choices(products, popularity, k=random.choice((1, 1, 1, 2, 2, 3)))
    )
    items = []
    for position, (product, price) in enumerate(chosen.items()):
        quantity = random.choice((1, 1, 1, 2, 2, 3))
        items.append(
            OrderItem(
                product_id=product.id,
                product_name=product.name,
                unit_price=price,
                quantity=quantity,
                subtotal=price * quantity,
                sort_order=position,
                created_at=moment,
            )
        )
    subtotal = sum((item.subtotal for item in items), Decimal(0))
    customer = (
        random.choice(customers) if customers and random.random() < 0.15 else None
    )
    cashier_id = random.choice(cashiers)
    status = "cancelled" if random.random() < 0.03 else "completed"
    return Order(
        order_number=number,
        customer_id=customer.id if customer else None,
        customer_name=customer.name if customer else WALK_IN_NAME,
        cashier_id=cashier_id,
        order_type=random.choice(("takeaway", "takeaway", "dine_in")),
        currency="USD",
        subtotal=subtotal,
        discount_amount=Decimal(0),
        total_amount=subtotal,
        status=status,
        notes="Demo order",
        created_at=moment,
        updated_at=moment,
        items=items,
        status_history=[
            OrderStatusHistory(
                new_status=status, changed_by=cashier_id, created_at=moment
            )
        ],
    )


def delete_demo_orders(session: Session) -> int:
    """Returns how many orders were removed. Real orders are never touched."""
    demo = select(Order.id).where(IS_DEMO)
    for child in (OrderItem, OrderStatusHistory):
        session.execute(delete(child).where(child.order_id.in_(demo)))
    removed = session.execute(delete(Order).where(IS_DEMO)).rowcount
    announce_order_change(session)
    return removed


def main() -> None:
    parser = argparse.ArgumentParser(description="Sample orders for the dashboard.")
    parser.add_argument(
        "--days", type=int, default=DAYS, help=f"1 to {MAX_DAYS}, today included"
    )
    parser.add_argument("--delete", action="store_true", help="remove all demo orders")
    options = parser.parse_args()
    if not 1 <= options.days <= MAX_DAYS:
        parser.error(f"--days must be from 1 to {MAX_DAYS}")
    with SessionLocal.begin() as session:
        if options.delete:
            message = f"Removed {delete_demo_orders(session)} demo orders."
        else:
            message = f"Added {add_demo_orders(session, options.days)} demo orders."
    print(message)


if __name__ == "__main__":
    main()
