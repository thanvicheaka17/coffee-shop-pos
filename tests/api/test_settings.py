from decimal import Decimal

import pytest
from sqlalchemy import select

from app.models import (
    Category,
    Modifier,
    ModifierGroup,
    Order,
    Product,
    ProductPrice,
    ProductVariant,
    Setting,
)
from app.services.order_service import round_total

URL = "/api/settings"
DEFAULTS = {
    "shop_name": None,
    "shop_address": None,
    "shop_phone": None,
    "default_currency": "USD",
    "supported_currencies": ["USD", "KHR"],
    "currency_display": "symbol",
    "khr_rate": 4000,
    "khr_rounding_rule": "none",
    "product_options": True,
    "receipt_paper_size": "80mm",
    "order_prefix": "ORD",
    "timezone": "Asia/Phnom_Penh",
}


@pytest.fixture
def cashier_headers(make_user, headers):
    return headers(make_user("dara", "cashier"))


@pytest.fixture
def call(client, make_user, headers):
    admin_headers = headers(make_user("boss", "admin"))

    def _call(method, url, data=None):
        return client.request(method, url, json=data, headers=admin_headers)

    return _call


def test_defaults_apply_until_saved(call, db):
    assert call("GET", URL).json() == DEFAULTS
    assert db.scalars(select(Setting)).all() == []


def test_update_saves_only_what_was_sent(call, db):
    changes = {
        "shop_name": " Kafe ",
        "timezone": "Asia/Bangkok",
        "receipt_paper_size": "58mm",
    }
    response = call("PUT", URL, changes)
    assert response.status_code == 200
    assert response.json() == DEFAULTS | changes | {"shop_name": "Kafe"}
    assert call("GET", URL).json() == response.json()
    assert {setting.key for setting in db.scalars(select(Setting))} == set(changes)

    # Saving again changes the same row, and null clears a shop detail.
    assert call("PUT", URL, {"shop_name": None}).json()["shop_name"] is None
    assert call("GET", URL).json() == DEFAULTS | changes | {"shop_name": None}
    assert len(db.scalars(select(Setting)).all()) == len(changes)


def test_one_setting(call):
    response = call("PUT", f"{URL}/order_prefix", {"value": "CAFE"})
    assert response.status_code == 200
    expected = {
        "key": "order_prefix",
        "value": "CAFE",
        "description": "Start of new order numbers",
    }
    assert response.json() == expected
    assert call("GET", f"{URL}/order_prefix").json() == expected
    assert call("GET", URL).json() == DEFAULTS | {"order_prefix": "CAFE"}


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("shop_name", "  "),
        ("shop_name", "x" * 151),
        ("shop_address", "nul\x00"),
        ("shop_phone", 12345678),
        ("default_currency", "EUR"),
        ("default_currency", None),
        ("supported_currencies", []),
        ("supported_currencies", ["USD", "USD"]),
        ("supported_currencies", ["USD", "EUR"]),
        ("supported_currencies", "USD"),
        ("supported_currencies", ["KHR"]),  # the default currency is USD
        ("currency_display", "words"),
        ("khr_rounding_rule", "nearest_50"),
        ("receipt_paper_size", "A4"),
        ("order_prefix", ""),
        ("order_prefix", "ORD-"),
        ("order_prefix", "TOOLONGPREFIX"),
        ("timezone", "Phnom Penh"),
        ("timezone", "Asia"),
        ("timezone", "../etc/passwd"),
        ("timezone", None),
    ],
)
def test_invalid_values_are_rejected(call, key, value):
    assert call("PUT", URL, {key: value}).status_code == 422
    response = call("PUT", f"{URL}/{key}", {"value": value})
    assert response.status_code == 422
    assert response.json()["detail"]
    assert call("GET", URL).json() == DEFAULTS


def test_default_currency_must_stay_supported(call):
    both = {"default_currency": "KHR", "supported_currencies": ["KHR"]}
    assert call("PUT", URL, both).status_code == 200
    assert call("PUT", f"{URL}/default_currency", {"value": "USD"}).status_code == 422
    assert call("GET", URL).json() == DEFAULTS | both


def test_nothing_is_saved_when_one_value_is_invalid(call):
    assert (
        call("PUT", URL, {"shop_name": "Kafe", "order_prefix": "-"}).status_code == 422
    )
    assert call("PUT", URL, {"shop_name": "Kafe", "tax_rate": 10}).status_code == 422
    assert call("GET", URL).json() == DEFAULTS


def test_unknown_setting_is_404(call):
    assert call("GET", f"{URL}/tax_rate").status_code == 404
    assert call("PUT", f"{URL}/tax_rate", {"value": 10}).status_code == 404


def test_unusable_saved_values_fall_back_to_the_default(call, db):
    db.add_all(
        [
            Setting(key="timezone", value="Mars"),
            Setting(key="order_prefix", value=7),
            Setting(key="old_setting", value=1),
        ]
    )
    db.commit()
    assert call("GET", URL).json() == DEFAULTS
    assert call("PUT", URL, {"timezone": "UTC"}).json() == DEFAULTS | {
        "timezone": "UTC"
    }


def test_access(client, cashier_headers):
    for url, body in ((URL, {"shop_name": "A"}), (f"{URL}/shop_name", {"value": "A"})):
        assert client.get(url).status_code == 401
        assert client.put(url, json=body).status_code == 401
        assert client.get(url, headers=cashier_headers).status_code == 200
        assert client.put(url, json=body, headers=cashier_headers).status_code == 403


# Effect on orders


@pytest.fixture
def order(client, db, cashier_headers):
    product = Product(name="Latte", category=Category(name="Hot", slug="hot"))
    product.prices = [
        ProductPrice(currency="USD", price=Decimal("2.55")),
        ProductPrice(currency="KHR", price=Decimal("10250.00")),
    ]
    db.add(product)
    db.commit()

    def _order(currency="USD", **data):
        body = {
            "order_type": "takeaway",
            "currency": currency,
            "items": [{"product_id": str(product.id), "quantity": 1}],
        }
        return client.post("/api/orders", json=body | data, headers=cashier_headers)

    return _order


def test_order_prefix_is_used_for_new_orders(call, order):
    assert order().json()["order_number"].startswith("ORD-")
    call("PUT", URL, {"order_prefix": "CAFE"})
    assert order().json()["order_number"].startswith("CAFE-")


def test_unsupported_currency_is_rejected(call, order):
    call("PUT", URL, {"supported_currencies": ["USD"]})
    assert order("KHR").status_code == 400
    assert order("USD").status_code == 201


def test_khr_total_is_rounded_and_saved(call, client, db, order, cashier_headers):
    before = order("KHR").json()
    assert before["total_amount"] == "10250.00"
    call("PUT", URL, {"khr_rounding_rule": "nearest_100"})

    rounded = order("KHR", discount_amount="10").json()
    assert (rounded["subtotal"], rounded["total_amount"]) == ("10250.00", "10200.00")
    receipt = client.get(
        f"/api/orders/{rounded['id']}/receipt", headers=cashier_headers
    ).json()
    assert receipt["order"]["total_amount"] == "10200.00"

    assert order("USD").json()["total_amount"] == "2.55"
    old_total = select(Order.total_amount).where(
        Order.order_number == before["order_number"]
    )
    assert db.scalar(old_total) == Decimal(10250)


@pytest.mark.parametrize(
    ("rule", "amount", "expected"),
    [
        ("none", "10250.50", "10250.50"),
        ("nearest_100", "10249.99", "10200"),
        ("nearest_100", "10250", "10300"),
        ("up_100", "10200.01", "10300"),
        ("up_100", "10200", "10200"),
        ("down_100", "10299.99", "10200"),
        ("down_100", "0", "0"),
    ],
)
def test_khr_rounding_rules(rule, amount, expected):
    assert round_total(Decimal(amount), "KHR", rule) == Decimal(expected)
    assert round_total(Decimal(amount), "USD", rule) == Decimal(amount)


def test_khr_prices_follow_the_rate(call, client, cashier_headers, db):
    product = Product(name="Latte", category=Category(name="Hot", slug="hot"))
    large = ProductVariant(name="Large", product=product)
    usd_only = ProductVariant(name="Small", product=product)
    group = ModifierGroup(name="Extras", selection_type="single", min_selection=0)
    shot = Modifier(
        name="Shot", additional_price_usd=Decimal("0.50"), additional_price_khr=1
    )
    free = Modifier(name="Ice", additional_price_usd=0, additional_price_khr=900)
    group.modifiers = [shot, free]
    db.add_all([product, large, usd_only, group])
    db.flush()
    for variant, currency, price in [
        (None, "USD", "2.25"),
        (None, "KHR", "1"),
        (large, "USD", "0.01"),
        (large, "KHR", "1"),
        (usd_only, "USD", "1"),
    ]:
        variant_id = variant and variant.id
        db.add(
            ProductPrice(
                product_id=product.id,
                variant_id=variant_id,
                currency=currency,
                price=price,
            )
        )
    db.commit()

    url = f"{URL}/khr-prices"
    assert client.post(url, headers=cashier_headers).status_code == 403
    assert call("PUT", URL, {"khr_rate": 0}).status_code == 422
    assert call("PUT", URL, {"khr_rate": 4110}).json()["khr_rate"] == 4110
    assert call("POST", url).json() == {"updated": 4}

    db.expire_all()
    rows = db.scalars(select(ProductPrice).where(ProductPrice.currency == "KHR"))
    # 2.25 x 4110 = 9247.50. The smallest price is 100, so nothing becomes free.
    assert {row.variant_id: row.price for row in rows} == {None: 9200, large.id: 100}
    assert (shot.additional_price_khr, free.additional_price_khr) == (2100, 0)
