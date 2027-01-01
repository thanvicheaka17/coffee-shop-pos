import time
import uuid
from decimal import Decimal

import pytest
from sqlalchemy import func, select

from app.models import (
    Category,
    Customer,
    Modifier,
    ModifierGroup,
    Order,
    OrderItem,
    OrderItemModifier,
    OrderStatusHistory,
    Product,
    ProductModifierGroup,
    ProductPrice,
    ProductVariant,
    Setting,
)
from app.repositories.order_repository import OrderRepository

URL = "/api/orders"


@pytest.fixture
def cashier(make_user):
    return make_user("dara", "cashier")


@pytest.fixture
def cashier_headers(cashier, headers):
    return headers(cashier)


@pytest.fixture
def set_price(db):
    def _set_price(product, variant=None, **prices):
        for currency, price in prices.items():
            db.add(
                ProductPrice(
                    product_id=product.id,
                    variant_id=variant.id if variant else None,
                    currency=currency,
                    price=Decimal(price),
                )
            )
        db.commit()

    return _set_price


@pytest.fixture
def latte(db, set_price):
    product = Product(name="Latte", category=Category(name="Hot", slug="hot"))
    db.add(product)
    db.commit()
    set_price(product, USD="2.50", KHR="10000")
    return product


@pytest.fixture
def large(db, latte, set_price):
    variant = ProductVariant(product_id=latte.id, name="Large")
    db.add(variant)
    db.commit()
    set_price(latte, variant, USD="3.25", KHR="13000")
    return variant


@pytest.fixture
def toppings(db, latte):
    group = ModifierGroup(name="Toppings", selection_type="multiple", max_selection=2)
    group.modifiers = [
        Modifier(
            name=name,
            additional_price_usd=Decimal(usd),
            additional_price_khr=Decimal(khr),
        )
        for name, usd, khr in (
            ("Oat", "0.50", 2000),
            ("Pearl", "0.35", 1500),
            ("Shot", 1, 4000),
        )
    ]
    db.add(ProductModifierGroup(product_id=latte.id, group=group))
    db.commit()
    return group.modifiers


@pytest.fixture
def post(client, latte, cashier_headers):
    """Send an order for one latte, changed by the given fields."""

    def _post(key=None, **data):
        body = {
            "order_type": "takeaway",
            "currency": "USD",
            "items": [_item(latte)],
        } | data
        extra = {"Idempotency-Key": key} if key else {}
        return client.post(URL, json=body, headers=cashier_headers | extra)

    return _post


def _item(product, quantity=1, **data):
    return {"product_id": str(product.id), "quantity": quantity} | {
        key: str(value) if isinstance(value, uuid.UUID) else value
        for key, value in data.items()
    }


def _count(db, model):
    return db.scalar(select(func.count()).select_from(model))


def test_simple_order(db, post, latte, cashier):
    response = post()
    assert response.status_code == 201
    body = response.json()
    assert body["order_number"].startswith("ORD-")
    # The Unix time. Earlier tests may have used up a few of the next seconds.
    assert -5 <= int(body["order_number"].removeprefix("ORD-")) - time.time() < 300
    assert (body["customer_id"], body["customer_name"]) == (None, "Walk-in")
    assert body["cashier"] == {"id": str(cashier.id), "name": "Dara"}
    assert (body["order_type"], body["currency"], body["status"]) == (
        "takeaway",
        "USD",
        "pending",
    )
    totals = (body["subtotal"], body["discount_amount"], body["total_amount"])
    assert [Decimal(total) for total in totals] == [Decimal("2.50"), 0, Decimal("2.50")]
    assert _count(db, Customer) == 0

    history = db.scalars(select(OrderStatusHistory)).one()
    assert (history.old_status, history.new_status) == (None, "pending")
    assert (str(history.order_id), history.changed_by) == (body["id"], cashier.id)


def test_checkout_creates_a_completed_order(
    client, db, post, cashier, make_user, headers
):
    order = post(key="checkout", completed=True).json()
    assert order["status"] == "completed"
    history = db.scalars(select(OrderStatusHistory)).one()
    assert (history.old_status, history.new_status) == (None, "completed")
    assert history.changed_by == cashier.id
    # A retry returns the same order. Completed orders stay final.
    assert post(key="checkout", completed=True).json()["id"] == order["id"]
    admin = headers(make_user("boss", "admin"))
    url = f"{URL}/{order['id']}/cancel"
    assert (
        client.post(url, json={"reason": "Mistake"}, headers=admin).status_code == 409
    )


@pytest.mark.parametrize(
    ("currency", "discount", "expected"),
    [
        # (3.25 + 0.50 + 0.35) x 2 = 8.20 and 2.50 x 5 = 12.50
        ("USD", "0.70", ["4.10", "8.20", "2.50", "12.50", "20.70", "20.00"]),
        # (13000 + 2000 + 1500) x 2 = 33000 and 10000 x 5 = 50000
        ("KHR", "3000", ["16500", "33000", "10000", "50000", "83000", "80000"]),
    ],
)
def test_totals_with_variant_and_modifiers(
    db, post, latte, large, toppings, currency, discount, expected
):
    oat, pearl, _ = toppings
    chosen = [str(pearl.id), str(oat.id)]
    items = [
        _item(latte, 2, variant_id=large.id, modifier_ids=chosen, notes="Less ice"),
        _item(latte, 5),
    ]
    response = post(
        currency=currency,
        items=items,
        discount_amount=discount,
        order_type="dine_in",
        notes="A4",
    )
    assert response.status_code == 201
    body = response.json()
    first, second = body["items"]
    amounts = [
        first["unit_price"],
        first["subtotal"],
        second["unit_price"],
        second["subtotal"],
        body["subtotal"],
        body["total_amount"],
    ]
    assert [Decimal(amount) for amount in amounts] == [
        Decimal(amount) for amount in expected
    ]
    assert (first["product_name"], first["variant_name"]) == ("Latte", "Large")
    assert [m["modifier_name"] for m in first["modifiers"]] == ["Oat", "Pearl"]
    assert (first["notes"], second["variant_name"], second["modifiers"]) == (
        "Less ice",
        None,
        [],
    )
    assert (body["order_type"], body["notes"]) == ("dine_in", "A4")
    assert (_count(db, OrderItem), _count(db, OrderItemModifier)) == (2, 2)


def test_customers(db, post):
    customer = Customer(name="Sok")
    db.add(customer)
    db.commit()
    named = post(customer_type="named", customer_name=" Bopha ").json()
    assert (named["customer_id"], named["customer_name"]) == (None, "Bopha")
    existing = post(customer_type="existing", customer_id=str(customer.id)).json()
    assert (existing["customer_id"], existing["customer_name"]) == (
        str(customer.id),
        "Sok",
    )
    assert (
        post(customer_type="existing", customer_id=str(uuid.uuid4())).status_code == 400
    )
    assert _count(db, Customer) == 1


@pytest.mark.parametrize(
    "data",
    [
        {"customer_type": "named"},
        {"customer_type": "named", "customer_name": "  "},
        {"customer_type": "named", "customer_name": "x" * 151},
        {"customer_type": "existing"},
        {"customer_type": "walk_in", "customer_name": "Bopha"},
        {"customer_type": "walk_in", "customer_id": str(uuid.uuid4())},
        {"order_type": "delivery"},
        {"order_type": None},
        {"currency": "EUR"},
        {"currency": None},
        {"items": []},
        {"discount_amount": "-0.01"},
        {"discount_amount": "0.001"},
        {"notes": "nul\x00"},
        {"total_amount": "0.01"},
        {"payment_method": "cash"},
    ],
)
def test_invalid_order_is_rejected(db, post, data):
    assert post(**data).status_code == 422
    assert _count(db, Order) == 0


@pytest.mark.parametrize(
    "data",
    [{"quantity": 0}, {"quantity": -1}, {"quantity": 1.5}, {"unit_price": "0.01"}],
)
def test_invalid_item_is_rejected(post, latte, data):
    assert post(items=[_item(latte) | data]).status_code == 422


def test_discount_cannot_exceed_subtotal(post):
    assert post(discount_amount="2.51").status_code == 400
    free = post(discount_amount="2.50")
    assert free.status_code == 201
    assert Decimal(free.json()["total_amount"]) == 0


def test_too_large_total_is_rejected(db, post, latte, set_price):
    latte.base_prices[0].price = Decimal("999999999999.99")
    db.commit()
    assert post(items=[_item(latte, 2)]).status_code == 400
    assert post(items=[_item(latte), _item(latte)]).status_code == 400


def test_unavailable_products_are_rejected(db, post, latte):
    assert (
        post(items=[_item(latte) | {"product_id": str(uuid.uuid4())}]).status_code
        == 400
    )
    latte.category.is_active = False
    db.commit()
    assert post().status_code == 400
    latte.category.is_active = True
    latte.is_active = False
    db.commit()
    assert post().status_code == 400


def test_unavailable_variants_are_rejected(db, post, latte, large, set_price):
    mocha = Product(name="Mocha", category_id=latte.category_id)
    db.add(mocha)
    db.commit()
    set_price(mocha, USD="3")
    assert post(items=[_item(mocha, variant_id=large.id)]).status_code == 400
    assert post(items=[_item(latte, variant_id=uuid.uuid4())]).status_code == 400
    large.is_active = False
    db.commit()
    assert post(items=[_item(latte, variant_id=large.id)]).status_code == 400


def test_modifier_rules_are_enforced(db, post, latte, toppings):
    ids = [str(modifier.id) for modifier in toppings]
    for chosen in (ids, [ids[0], ids[0]], [str(uuid.uuid4())]):
        assert post(items=[_item(latte, modifier_ids=chosen)]).status_code == 400
    toppings[0].is_active = False
    db.commit()
    assert post(items=[_item(latte, modifier_ids=ids[:1])]).status_code == 400

    toppings[0].group.is_required = True
    toppings[0].group.min_selection = 1
    db.commit()
    assert post().status_code == 400
    assert post(items=[_item(latte, modifier_ids=ids[1:2])]).status_code == 201


def test_missing_price_is_rejected(db, post, latte, large):
    """There is no fallback to the product's price or to the other currency."""
    db.delete(next(price for price in large.prices if price.currency == "KHR"))
    db.commit()
    db.expire_all()
    with_variant = [_item(latte, variant_id=large.id)]
    response = post(currency="KHR", items=with_variant)
    assert response.status_code == 400
    assert response.json()["detail"] == "No KHR price is set for Latte (Large)"
    assert post(currency="USD", items=with_variant).status_code == 201
    assert post(currency="KHR").status_code == 201


def test_nothing_is_saved_when_one_item_fails(db, post, latte):
    bad = _item(latte) | {"product_id": str(uuid.uuid4())}
    assert post(items=[_item(latte), bad]).status_code == 400
    for model in (Order, OrderItem, OrderStatusHistory):
        assert _count(db, model) == 0


def test_order_numbers_are_unique(post):
    assert len({post().json()["order_number"] for _ in range(3)}) == 3


def test_retry_returns_the_first_order(db, post, latte):
    first = post(key="abc")
    assert first.status_code == 201
    # The retry must work even if the product was changed or deactivated in between.
    latte.name, latte.is_active = "New name", False
    db.commit()
    retry = post(key="abc")
    assert (retry.status_code, retry.json()) == (201, first.json())
    assert _count(db, Order) == 1


def test_key_cannot_be_reused_for_another_order(
    client, db, post, latte, make_user, headers
):
    assert post(key="abc").status_code == 201
    assert post(key="abc", order_type="dine_in").status_code == 409
    body = {"order_type": "takeaway", "currency": "USD", "items": [_item(latte)]}
    other = headers(make_user("sok", "cashier")) | {"Idempotency-Key": "abc"}
    assert client.post(URL, json=body, headers=other).status_code == 409
    assert post(key="def").status_code == 201
    assert post(key="x" * 256).status_code == 422
    assert _count(db, Order) == 2


def test_parallel_retry_returns_the_first_order(db, post, monkeypatch):
    """The first lookup misses the order, as if it was saved just after it."""
    first = post(key="abc").json()
    find = OrderRepository.get_by_idempotency_key
    calls = []

    def miss_once(self, key):
        calls.append(key)
        return None if len(calls) == 1 else find(self, key)

    monkeypatch.setattr(OrderRepository, "get_by_idempotency_key", miss_once)
    retry = post(key="abc")
    assert (retry.status_code, retry.json()["id"], len(calls)) == (201, first["id"], 2)
    assert _count(db, Order) == 1


def test_later_changes_do_not_affect_the_order(db, post, latte, large, toppings):
    customer = Customer(name="Sok")
    db.add(customer)
    db.commit()
    oat = toppings[0]
    data = {
        "key": "abc",
        "customer_type": "existing",
        "customer_id": str(customer.id),
        "items": [_item(latte, variant_id=large.id, modifier_ids=[str(oat.id)])],
    }
    before = post(**data).json()
    customer.name = latte.name = large.name = oat.name = "Changed"
    oat.additional_price_usd = large.prices[0].price = Decimal(9)
    db.commit()
    db.expire_all()
    assert post(**data).json() == before


def test_access(client, latte, make_user, headers, db):
    from app.models import Role

    body = {"order_type": "takeaway", "currency": "USD", "items": [_item(latte)]}
    assert client.post(URL, json=body).status_code == 401
    db.add(Role(name="Viewer", slug="viewer", permissions=["orders.view"]))
    db.commit()
    viewer = headers(make_user("vi", "viewer"))
    assert client.post(URL, json=body, headers=viewer).status_code == 403
    admin = headers(make_user("boss", "admin"))
    assert client.post(URL, json=body, headers=admin).status_code == 201


def test_required_modifiers_are_not_asked_for_with_options_off(
    db, post, latte, toppings
):
    group = db.scalar(select(ModifierGroup))
    group.is_required, group.min_selection = True, 1
    db.commit()
    assert post(items=[_item(latte)]).status_code == 400

    db.add(Setting(key="product_options", value=False, description=""))
    db.commit()
    response = post(items=[_item(latte)])
    assert response.status_code == 201
    assert Decimal(response.json()["total_amount"]) == Decimal("2.50")
