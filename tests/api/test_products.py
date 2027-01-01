import uuid
from datetime import UTC, datetime
from decimal import Decimal

import pytest

from app.models import Category, Order, OrderItem, Product, ProductPrice, ProductVariant

URL = "/api/products"


@pytest.fixture
def admin(make_user):
    return make_user("boss", "admin")


@pytest.fixture
def admin_headers(admin, headers):
    return headers(admin)


@pytest.fixture
def cashier_headers(make_user, headers):
    return headers(make_user("dara", "cashier"))


@pytest.fixture
def make_category(db):
    def _make_category(slug="hot", *, is_active=True):
        category = Category(name=slug.title(), slug=slug, is_active=is_active)
        db.add(category)
        db.commit()
        return category

    return _make_category


@pytest.fixture
def category(make_category):
    return make_category()


@pytest.fixture
def create(client, admin_headers, category):
    def _create(**data):
        body = {"name": "Latte", "category_id": str(category.id)} | data
        return client.post(URL, json=body, headers=admin_headers)

    return _create


def _names(response):
    return [product["name"] for product in response.json()["data"]["items"]]


def test_only_name_and_category_are_required(client, admin_headers, create, category):
    response = create(name=" Latte ")
    assert response.status_code == 201
    body = response.json()
    assert (body["name"], body["category"]["id"]) == ("Latte", str(category.id))
    assert body["sku"].startswith("latte-")
    assert (body["description"], body["image_url"], body["prices"]) == (None, None, [])
    assert body["is_active"] is True
    assert client.get(f"{URL}/{body['id']}", headers=admin_headers).json() == body


def test_create_requires_name_and_category(client, admin_headers, category):
    for body in ({"name": "Latte"}, {"category_id": str(category.id)}):
        assert client.post(URL, json=body, headers=admin_headers).status_code == 422


def test_supplied_sku_is_kept_and_unique(client, admin_headers, create):
    assert create(sku="LAT-1").json()["sku"] == "LAT-1"
    assert create(sku="LAT-1").status_code == 409
    url = f"{URL}/{create(sku='LAT-2').json()['id']}"
    assert (
        client.put(url, json={"sku": "LAT-1"}, headers=admin_headers).status_code == 409
    )
    assert (
        client.put(url, json={"sku": None}, headers=admin_headers).json()["sku"] is None
    )


def test_generated_sku_fits(create):
    assert create(name="x" * 200).status_code == 201


@pytest.mark.parametrize(
    "data",
    [
        {"name": "  "},
        {"name": None},
        {"name": "x" * 201},
        {"name": "nul\x00"},
        {"sku": "  "},
        {"sku": "x" * 101},
        {"category_id": None},
        {"is_active": None},
    ],
)
def test_invalid_input_is_rejected(client, admin_headers, create, data):
    assert create(**data).status_code == 422
    url = f"{URL}/{create().json()['id']}"
    assert client.put(url, json=data, headers=admin_headers).status_code == 422


def test_category_must_exist_and_be_active(
    client, admin_headers, create, make_category
):
    inactive = str(make_category("old", is_active=False).id)
    url = f"{URL}/{create().json()['id']}"
    for category_id, expected in ((inactive, 400), (str(uuid.uuid4()), 404)):
        data = {"category_id": category_id}
        assert create(**data).status_code == expected
        assert client.put(url, json=data, headers=admin_headers).status_code == expected


def test_product_can_stay_in_a_deactivated_category(
    client, db, admin_headers, create, category
):
    url = f"{URL}/{create().json()['id']}"
    category.is_active = False
    db.commit()
    data = {"name": "Mocha", "category_id": str(category.id)}
    assert client.put(url, json=data, headers=admin_headers).status_code == 200


def test_update_keeps_omitted_fields(client, admin_headers, create, make_category):
    before = create(sku="LAT", description="Milk", image_url="/latte.png").json()
    url = f"{URL}/{before['id']}"
    cold = make_category("cold")
    changes = {"name": "Iced latte", "description": None, "category_id": str(cold.id)}
    body = client.put(url, json=changes, headers=admin_headers).json()
    assert (body["name"], body["description"]) == ("Iced latte", None)
    assert body["category"]["slug"] == "cold"
    assert (body["sku"], body["image_url"]) == ("LAT", "/latte.png")
    assert client.get(url, headers=admin_headers).json() == body


def test_list_sorts_by_name_or_newest_first(client, admin_headers, create, db):
    for day, name in enumerate(["Mocha", "Americano", "Latte"], start=1):
        product = db.get(Product, uuid.UUID(create(name=name).json()["id"]))
        product.created_at = datetime(2026, 1, day, tzinfo=UTC)
    db.commit()

    def get(**params):
        return client.get(URL, params=params, headers=admin_headers)

    assert _names(get()) == ["Americano", "Latte", "Mocha"]
    assert _names(get(sort="newest")) == ["Latte", "Americano", "Mocha"]
    assert (
        get(sort="newest")
        .json()["data"]["items"][0]["created_at"]
        .startswith("2026-01-03")
    )
    assert get(sort="price").status_code == 422


def test_list_filters_and_paginates(client, admin_headers, create, make_category):
    cold = str(make_category("cold").id)
    create(name="Latte", sku="AAA")
    create(name="Frappe", sku="BBB", category_id=cold)
    create(name="Old", sku="CCC", is_active=False)

    def get(**params):
        return client.get(URL, params=params, headers=admin_headers)

    assert _names(get()) == ["Frappe", "Latte", "Old"]
    assert _names(get(is_active=True)) == ["Frappe", "Latte"]
    assert _names(get(is_active=False)) == ["Old"]
    assert _names(get(category_id=cold)) == ["Frappe"]
    assert _names(get(query="LAT")) == ["Latte"]
    assert _names(get(query="bbb")) == ["Frappe"]
    assert _names(get(query="%")) == []
    page = get(page=2, page_size=2)
    assert _names(page) == ["Old"]
    assert page.json()["data"]["total"] == 3


def test_delete_deactivates_and_can_be_undone(client, admin_headers, create):
    url = f"{URL}/{create().json()['id']}"
    assert client.delete(url, headers=admin_headers).status_code == 204
    assert client.get(url, headers=admin_headers).json()["is_active"] is False
    body = client.put(url, json={"is_active": True}, headers=admin_headers).json()
    assert body["is_active"] is True


def test_permanent_delete(client, db, admin_headers, cashier_headers, create):
    product_id = create().json()["id"]
    url = f"{URL}/{product_id}"
    variant = ProductVariant(product_id=uuid.UUID(product_id), name="Large")
    db.add(variant)
    db.flush()
    for variant_id in (None, variant.id):
        db.add(
            ProductPrice(
                product_id=variant.product_id,
                variant_id=variant_id,
                currency="USD",
                price=2,
            )
        )
    db.commit()
    params = {"permanent": True}
    assert client.delete(url, params=params, headers=cashier_headers).status_code == 403
    assert client.delete(url, params=params, headers=admin_headers).status_code == 204
    assert client.get(url, headers=admin_headers).status_code == 404
    assert client.delete(url, params=params, headers=admin_headers).status_code == 404
    assert db.query(ProductVariant).count() == db.query(ProductPrice).count() == 0


def test_changes_do_not_affect_past_orders(client, db, admin, admin_headers, create):
    product_id = create().json()["id"]
    url = f"{URL}/{product_id}"
    order = Order(
        order_number="A1",
        customer_name="Walk-in",
        cashier_id=admin.id,
        order_type="takeaway",
        currency="USD",
        subtotal=Decimal("2.50"),
        total_amount=Decimal("2.50"),
    )
    item = OrderItem(
        order=order,
        product_id=uuid.UUID(product_id),
        product_name="Latte",
        unit_price=Decimal("2.50"),
        quantity=1,
        subtotal=Decimal("2.50"),
    )
    db.add_all([order, item])
    db.commit()

    client.put(url, json={"name": "Mocha"}, headers=admin_headers)
    prices = {"prices": [{"currency": "USD", "price": "9.00"}]}
    assert (
        client.put(f"{url}/prices", json=prices, headers=admin_headers).status_code
        == 200
    )
    assert client.delete(url, headers=admin_headers).status_code == 204
    refused = client.delete(url, params={"permanent": True}, headers=admin_headers)
    assert refused.status_code == 409
    assert client.get(url, headers=admin_headers).status_code == 200
    db.refresh(item)
    assert (str(item.product_id), item.product_name) == (product_id, "Latte")
    assert item.unit_price == Decimal("2.50")


def test_prices_are_replaced(client, admin_headers, create):
    product_url = f"{URL}/{create().json()['id']}"
    url = f"{product_url}/prices"
    assert client.get(url, headers=admin_headers).json() == []

    usd, khr = (
        {"currency": "USD", "price": "2.50"},
        {"currency": "KHR", "price": "10000.00"},
    )
    new_usd = usd | {"price": "3.00"}
    for sent, expected in (
        ([khr, usd], [usd, khr]),
        ([new_usd], [new_usd]),
        ([khr], [khr]),
        ([], []),
    ):
        response = client.put(url, json={"prices": sent}, headers=admin_headers)
        assert (response.status_code, response.json()) == (200, expected)
        assert client.get(url, headers=admin_headers).json() == expected
        assert (
            client.get(product_url, headers=admin_headers).json()["prices"] == expected
        )


def test_variant_prices_are_not_touched(client, db, admin_headers, create):
    product = db.get(Product, uuid.UUID(create().json()["id"]))
    variant = ProductVariant(product_id=product.id, name="Large")
    db.add(variant)
    db.flush()
    price = ProductPrice(
        product_id=product.id,
        variant_id=variant.id,
        currency="USD",
        price=Decimal("4.00"),
    )
    db.add(price)
    db.commit()
    url = f"{URL}/{product.id}/prices"
    assert client.get(url, headers=admin_headers).json() == []
    assert (
        client.put(url, json={"prices": []}, headers=admin_headers).status_code == 200
    )
    db.refresh(price)
    assert price.price == Decimal("4.00")


@pytest.mark.parametrize(
    "prices",
    [
        [{"currency": "EUR", "price": "1"}],
        [{"currency": "USD", "price": "-1"}],
        [{"currency": "USD", "price": "1.234"}],
        [{"currency": "USD", "price": "1234567890123"}],
        [{"currency": "USD", "price": None}],
        [{"currency": "USD", "price": "1"}, {"currency": "USD", "price": "2"}],
        None,
    ],
)
def test_invalid_prices_are_rejected(client, admin_headers, create, prices):
    url = f"{URL}/{create().json()['id']}/prices"
    response = client.put(url, json={"prices": prices}, headers=admin_headers)
    assert response.status_code == 422


def test_cashier_sees_only_active(client, db, create, make_category, cashier_headers):
    closed = make_category("closed")
    active = create(name="Active").json()["id"]
    hidden = [
        create(name="Inactive", is_active=False).json()["id"],
        create(name="Closed", category_id=str(closed.id)).json()["id"],
    ]
    closed.is_active = False
    db.commit()
    for params in ({}, {"is_active": False}):
        assert _names(client.get(URL, params=params, headers=cashier_headers)) == [
            "Active"
        ]
    for path in ("", "/prices"):
        response = client.get(f"{URL}/{active}{path}", headers=cashier_headers)
        assert response.status_code == 200
        for product_id in hidden:
            response = client.get(f"{URL}/{product_id}{path}", headers=cashier_headers)
            assert response.status_code == 404


def test_unknown_product_is_404(client, admin_headers):
    url = f"{URL}/{uuid.uuid4()}"
    for method, path, data in (
        ("GET", url, None),
        ("PUT", url, {"name": "A"}),
        ("DELETE", url, None),
        ("GET", f"{url}/prices", None),
        ("PUT", f"{url}/prices", {"prices": []}),
    ):
        response = client.request(method, path, json=data, headers=admin_headers)
        assert response.status_code == 404


def test_only_managers_can_change(client, create, category, cashier_headers):
    url = f"{URL}/{create().json()['id']}"
    for method, path, data in (
        ("POST", URL, {"name": "A", "category_id": str(category.id)}),
        ("PUT", url, {"name": "A"}),
        ("DELETE", url, None),
        ("PUT", f"{url}/prices", {"prices": []}),
    ):
        assert client.request(method, path, json=data).status_code == 401
        response = client.request(method, path, json=data, headers=cashier_headers)
        assert response.status_code == 403
    assert client.get(URL).status_code == 401
