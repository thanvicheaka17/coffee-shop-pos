from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select

from app.models import Order, OrderItem, OrderStatusHistory
from app.seeders.category_seeder import seed_categories
from app.seeders.customer_seeder import seed_customers
from app.seeders.modifier_seeder import seed_modifiers
from app.seeders.order_seeder import add_demo_orders, delete_demo_orders
from app.seeders.product_seeder import seed_products


def test_demo_orders_can_be_added_and_removed_without_touching_real_ones(db, make_user):
    for seed in (seed_categories, seed_modifiers, seed_products, seed_customers):
        seed(db)
    cashier = make_user()
    real = Order(
        order_number="ORD-000001", customer_name="Walk-in", cashier_id=cashier.id,
        order_type="takeaway", currency="USD", subtotal=1, total_amount=1,
        status_history=[OrderStatusHistory(new_status="pending", changed_by=cashier.id)],
    )  # fmt: skip
    db.add(real)
    db.commit()

    now = datetime.now(UTC)
    added = add_demo_orders(db, 10, now)
    db.flush()
    demo = db.scalars(select(Order).where(Order.id != real.id)).all()
    assert len(demo) == added > 10
    assert all(now - timedelta(days=11) < order.created_at <= now for order in demo)
    assert all(
        order.total_amount == sum(item.subtotal for item in order.items)
        for order in demo
    )
    with pytest.raises(SystemExit):
        add_demo_orders(db, 10, now)

    assert delete_demo_orders(db) == added
    assert db.scalars(select(Order.order_number)).all() == ["ORD-000001"]
    assert db.scalar(select(func.count(OrderItem.id))) == 0
    assert db.scalar(select(func.count(OrderStatusHistory.id))) == 1
