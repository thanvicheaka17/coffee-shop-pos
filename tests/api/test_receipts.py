import uuid
from decimal import Decimal

import pytest

from app.models import (
    Category,
    Order,
    OrderItem,
    OrderItemModifier,
    Product,
    ProductPrice,
    ProductVariant,
    Role,
    Setting,
)


@pytest.fixture
def cashier(make_user):
    return make_user("dara", "cashier")


@pytest.fixture
def cashier_headers(cashier, headers):
    return headers(cashier)


@pytest.fixture
def set_settings(db):
    def _set_settings(**values):
        db.add_all(Setting(key=key, value=value) for key, value in values.items())
        db.commit()

    return _set_settings


@pytest.fixture
def product(db):
    product = Product(name="Latte", category=Category(name="Hot", slug="hot"))
    db.add(product)
    db.commit()
    return product


@pytest.fixture
def make_order(db, cashier, product):
    """Two items: 2 x (unit) with a modifier, and 1 x (unit) without."""

    def _make_order(currency="USD", unit="3.75", extra="0.50", discount="1.25", **data):
        unit, extra, discount = Decimal(unit), Decimal(extra), Decimal(discount)
        order = Order(
            order_number="ORD-000001",
            customer_name="Bopha",
            cashier_id=cashier.id,
            order_type="dine_in",
            currency=currency,
            subtotal=unit * 3,
            discount_amount=discount,
            total_amount=unit * 3 - discount,
            items=[
                OrderItem(
                    product_id=product.id,
                    product_name="Latte",
                    variant_name="Large",
                    unit_price=unit,
                    quantity=2,
                    subtotal=unit * 2,
                    sort_order=0,
                    modifiers=[
                        OrderItemModifier(modifier_name="Oat", additional_price=extra)
                    ],
                ),
                OrderItem(
                    product_id=product.id,
                    product_name="Latte",
                    unit_price=unit,
                    quantity=1,
                    subtotal=unit,
                    sort_order=1,
                ),
            ],
            **data,
        )
        db.add(order)
        db.commit()
        return order

    return _make_order


@pytest.fixture
def get_receipt(client, cashier_headers):
    def _get_receipt(order):
        response = client.get(
            f"/api/orders/{order.id}/receipt", headers=cashier_headers
        )
        assert response.status_code == 200, response.text
        return response.json()

    return _get_receipt


@pytest.mark.parametrize(
    ("amounts", "expected"),
    [
        (
            ("USD", "3.75", "0.50", "1.25"),
            ("3.75", "0.50", "7.50", "11.25", "1.25", "10.00"),
        ),
        (
            ("KHR", "15000", "2000", "5000"),
            ("15000.00", "2000.00", "30000.00", "45000.00", "5000.00", "40000.00"),
        ),
    ],
)
def test_complete_receipt(set_settings, make_order, get_receipt, amounts, expected):
    set_settings(
        shop_name="Kafe",
        shop_address="Street 51",
        shop_phone="012345678",
        receipt_paper_size="80mm",
        order_prefix="not on the receipt",
    )
    unit, extra, double, subtotal, discount, total = expected
    body = get_receipt(make_order(*amounts))
    assert body["order"].pop("created_at")
    # The exact content, so no payment information can slip in.
    assert body == {
        "shop": {"name": "Kafe", "address": "Street 51", "phone": "012345678"},
        "paper_size": "80mm",
        "cashier_name": "Dara",
        "order": {
            "order_number": "ORD-000001",
            "status": "pending",
            "customer_name": "Bopha",
            "order_type": "dine_in",
            "currency": amounts[0],
            "items": [
                {
                    "product_name": "Latte",
                    "variant_name": "Large",
                    "modifiers": [{"name": "Oat", "additional_price": extra}],
                    "quantity": 2,
                    "unit_price": unit,
                    "subtotal": double,
                },
                {
                    "product_name": "Latte",
                    "variant_name": None,
                    "modifiers": [],
                    "quantity": 1,
                    "unit_price": unit,
                    "subtotal": unit,
                },
            ],
            "subtotal": subtotal,
            "discount_amount": discount,
            "total_amount": total,
        },
    }


def test_receipt_works_without_saved_settings(make_order, get_receipt):
    body = get_receipt(make_order())
    assert body["shop"] == {"name": None, "address": None, "phone": None}
    assert body["paper_size"] == "80mm"


def test_unusable_settings_do_not_block_the_receipt(
    set_settings, make_order, get_receipt
):
    set_settings(shop_name="Kafe", shop_phone=12345678, receipt_paper_size="A4")
    body = get_receipt(make_order())
    assert body["shop"] == {"name": "Kafe", "address": None, "phone": None}
    assert body["paper_size"] == "80mm"


def test_receipt_keeps_the_original_names_and_prices(
    client, db, product, cashier_headers, get_receipt
):
    variant = ProductVariant(product_id=product.id, name="Large")
    db.add(variant)
    db.flush()
    price = ProductPrice(
        product_id=product.id,
        variant_id=variant.id,
        currency="USD",
        price=Decimal("3.25"),
    )
    db.add(price)
    db.commit()
    item = {"product_id": str(product.id), "variant_id": str(variant.id), "quantity": 2}
    created = client.post(
        "/api/orders",
        json={"order_type": "takeaway", "currency": "USD", "items": [item]},
        headers=cashier_headers,
    )
    assert created.status_code == 201
    order = db.get(Order, uuid.UUID(created.json()["id"]))
    before = get_receipt(order)
    assert before["order"]["total_amount"] == "6.50"

    product.name = variant.name = "Changed"
    price.price = Decimal(9)
    product.is_active = variant.is_active = False
    db.commit()
    assert get_receipt(order) == before


def test_cancelled_order_is_marked(make_order, get_receipt):
    assert get_receipt(make_order(status="cancelled"))["order"]["status"] == "cancelled"


def test_unknown_order_is_404(client, cashier_headers):
    url = f"/api/orders/{uuid.uuid4()}/receipt"
    assert client.get(url, headers=cashier_headers).status_code == 404


def test_access(client, db, make_order, make_user, headers):
    url = f"/api/orders/{make_order().id}/receipt"
    db.add(Role(name="Viewer", slug="viewer", permissions=["orders.view"]))
    db.commit()
    assert client.get(url).status_code == 401
    assert (
        client.get(url, headers=headers(make_user("vi", "viewer"))).status_code == 403
    )
    assert (
        client.get(url, headers=headers(make_user("boss", "admin"))).status_code == 200
    )
