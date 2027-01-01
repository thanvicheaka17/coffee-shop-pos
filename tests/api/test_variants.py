import uuid
from decimal import Decimal

import pytest
from fastapi import HTTPException

from app.models import Category, Order, OrderItem, Product, ProductVariant
from app.services.variant_service import VariantService

URL = "/api/variants"
USD = {"currency": "USD", "price": "2.50"}
KHR = {"currency": "KHR", "price": "10000.00"}


@pytest.fixture
def admin(make_user):
    return make_user("boss", "admin")


@pytest.fixture
def cashier_headers(make_user, headers):
    return headers(make_user("dara", "cashier"))


@pytest.fixture
def call(client, admin, headers):
    admin_headers = headers(admin)

    def _call(method, url, data=None, **params):
        return client.request(
            method, url, json=data, params=params, headers=admin_headers
        )

    return _call


@pytest.fixture
def make_product(db):
    def _make_product(name="Latte"):
        slug = name.lower()
        product = Product(name=name, category=Category(name=name, slug=slug))
        db.add(product)
        db.commit()
        return product

    return _make_product


@pytest.fixture
def product(make_product):
    return make_product()


@pytest.fixture
def url(product):
    return f"/api/products/{product.id}/variants"


@pytest.fixture
def make_variant(db, product):
    def _make_variant(name="Large", **data):
        variant = ProductVariant(**{"product_id": product.id, "name": name} | data)
        db.add(variant)
        db.commit()
        return variant

    return _make_variant


def _items(response):
    return response.json()["data"]["items"]


def _names(response):
    return [variant["name"] for variant in _items(response)]


def test_create_update_and_deactivate(call, product, url):
    response = call("POST", url, {"name": " Large "})
    assert response.status_code == 201
    created = response.json()
    assert created == {
        "id": created["id"],
        "product_id": str(product.id),
        "name": "Large",
        "is_active": True,
        "prices": [],
    }

    variant_url = f"{URL}/{created['id']}"
    assert call("PUT", variant_url, {"name": "XL"}).json() == created | {"name": "XL"}
    assert call("DELETE", variant_url).status_code == 204
    inactive = created | {"name": "XL", "is_active": False}
    assert _items(call("GET", url)) == [inactive]
    # Renaming does not reactivate.
    assert call("PUT", variant_url, {"name": "Big"}).json()["is_active"] is False
    assert call("PUT", variant_url, {"is_active": True}).json()["is_active"] is True


@pytest.mark.parametrize(
    "data",
    [
        {"name": "  "},
        {"name": None},
        {"name": "x" * 101},
        {"name": "nul\x00"},
        {"is_active": None},
    ],
)
def test_invalid_input_is_rejected(call, url, make_variant, data):
    assert call("POST", url, {"name": "Large"} | data).status_code == 422
    assert call("PUT", f"{URL}/{make_variant().id}", data).status_code == 422


def test_list_shows_only_variants_of_the_product(call, url, make_product, make_variant):
    make_variant("Small")
    make_variant("Large")
    make_variant("Old", is_active=False)
    make_variant("Other", product_id=make_product("Mocha").id)
    assert sorted(_names(call("GET", url))) == ["Large", "Old", "Small"]
    assert sorted(_names(call("GET", url, is_active=True))) == ["Large", "Small"]
    assert _names(call("GET", url, is_active=False)) == ["Old"]
    assert _names(call("GET", url, query="SMA")) == ["Small"]
    page = call("GET", url, page=2, page_size=2)
    assert (len(_items(page)), page.json()["data"]["total"]) == (1, 3)


def test_prices_are_replaced(call, url, make_variant):
    prices_url = f"{URL}/{make_variant().id}/prices"
    new_usd = USD | {"price": "3.00"}
    for sent, expected in (
        ([KHR, USD], [USD, KHR]),
        ([new_usd], [new_usd]),
        ([KHR], [KHR]),
        ([], []),
    ):
        response = call("PUT", prices_url, {"prices": sent})
        assert (response.status_code, response.json()) == (200, expected)
        assert _items(call("GET", url))[0]["prices"] == expected


def test_prices_are_independent(call, url, product, make_variant):
    small, large = make_variant("Small"), make_variant("Large")
    product_prices = f"/api/products/{product.id}/prices"
    prices = {"product": "2.00", "Small": "1.50", "Large": "3.00"}
    urls = {
        "product": product_prices,
        "Small": f"{URL}/{small.id}/prices",
        "Large": f"{URL}/{large.id}/prices",
    }
    for name, price in prices.items():
        data = {"prices": [USD | {"price": price}]}
        assert call("PUT", urls[name], data).status_code == 200
    call("PUT", urls["Small"], {"prices": []})
    call("PUT", product_prices, {"prices": [KHR]})

    assert call("GET", product_prices).json() == [KHR]
    saved = {variant["name"]: variant["prices"] for variant in _items(call("GET", url))}
    assert saved == {"Small": [], "Large": [USD | {"price": "3.00"}]}


@pytest.mark.parametrize(
    "prices",
    [
        [USD | {"currency": "EUR"}],
        [USD | {"price": "-1"}],
        [USD | {"price": "1.234"}],
        [USD, USD],
        None,
    ],
)
def test_invalid_prices_are_rejected(call, make_variant, prices):
    response = call("PUT", f"{URL}/{make_variant().id}/prices", {"prices": prices})
    assert response.status_code == 422


def test_changes_do_not_affect_past_orders(call, db, admin, product, make_variant):
    variant = make_variant("Large")
    amount = Decimal("2.50")
    order = Order(
        order_number="A1",
        customer_name="Walk-in",
        cashier_id=admin.id,
        order_type="takeaway",
        currency="USD",
        subtotal=amount,
        total_amount=amount,
    )
    item = OrderItem(
        order=order,
        product_id=product.id,
        variant_id=variant.id,
        product_name="Latte",
        variant_name="Large",
        unit_price=amount,
        quantity=1,
        subtotal=amount,
    )
    db.add_all([order, item])
    db.commit()

    variant_url = f"{URL}/{variant.id}"
    assert call("PUT", variant_url, {"name": "XL"}).status_code == 200
    prices = {"prices": [USD | {"price": "9.00"}]}
    assert call("PUT", f"{variant_url}/prices", prices).status_code == 200
    assert call("DELETE", variant_url).status_code == 204
    db.refresh(item)
    assert (item.variant_id, item.variant_name, item.unit_price) == (
        variant.id,
        "Large",
        amount,
    )


def test_selection_must_be_active_and_belong_to_the_product(
    db, product, make_product, make_variant
):
    service = VariantService(db)
    large = make_variant("Large")
    assert service.validate_selection(product, large.id) is large
    inactive = make_variant("Old", is_active=False)
    unrelated = make_variant("Other", product_id=make_product("Mocha").id)
    for variant_id in (inactive.id, unrelated.id, uuid.uuid4()):
        with pytest.raises(HTTPException) as error:
            service.validate_selection(product, variant_id)
        assert error.value.status_code == 400


def test_cashier_sees_only_active(
    client, db, product, url, make_variant, cashier_headers
):
    make_variant("Large")
    make_variant("Old", is_active=False)
    for params in ({}, {"is_active": False}):
        assert _names(client.get(url, params=params, headers=cashier_headers)) == [
            "Large"
        ]
    product.is_active = False
    db.commit()
    assert client.get(url, headers=cashier_headers).status_code == 404


def test_unknown_ids_are_404(call):
    unknown = uuid.uuid4()
    for method, path, data in (
        ("GET", f"/api/products/{unknown}/variants", None),
        ("POST", f"/api/products/{unknown}/variants", {"name": "A"}),
        ("PUT", f"{URL}/{unknown}", {"name": "A"}),
        ("DELETE", f"{URL}/{unknown}", None),
        ("PUT", f"{URL}/{unknown}/prices", {"prices": []}),
    ):
        assert call(method, path, data).status_code == 404


def test_access(client, url, make_variant, cashier_headers):
    variant_url = f"{URL}/{make_variant().id}"
    for method, path, data, cashier_status in (
        ("GET", url, None, 200),
        ("POST", url, {"name": "A"}, 403),
        ("PUT", variant_url, {"name": "A"}, 403),
        ("DELETE", variant_url, None, 403),
        ("PUT", f"{variant_url}/prices", {"prices": []}, 403),
    ):
        assert client.request(method, path, json=data).status_code == 401
        response = client.request(method, path, json=data, headers=cashier_headers)
        assert response.status_code == cashier_status
