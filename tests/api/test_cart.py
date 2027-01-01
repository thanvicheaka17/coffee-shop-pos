import pytest

from app.models import Category, Order, Product, ProductPrice, SavedCart

URL = "/api/cart"
CART = {"lines": [{"key": "a", "quantity": 2}], "customer": {"name": "សុខ"}}


@pytest.fixture
def cashier(make_user):
    return make_user("dara", "cashier")


@pytest.fixture
def order(db):
    product = Product(name="Latte", category=Category(name="Hot", slug="hot"))
    db.add(product)
    db.commit()
    db.add(ProductPrice(product_id=product.id, currency="USD", price="2.50"))
    db.commit()
    return {
        "customer_type": "walk_in",
        "order_type": "takeaway",
        "currency": "USD",
        "items": [{"product_id": str(product.id), "quantity": 1, "modifier_ids": []}],
        "discount_amount": "0",
    }


def saved(client, auth):
    return client.get(URL, headers=auth).json()["data"]


def test_each_user_has_one_cart(client, db, cashier, make_user, headers):
    mine, other = headers(cashier), headers(make_user("sok", "cashier"))
    assert saved(client, mine) is None
    for cart in ({"lines": []}, CART):
        assert client.put(URL, json={"data": cart}, headers=mine).status_code == 204
    assert saved(client, mine) == CART
    assert saved(client, other) is None
    assert db.query(SavedCart).count() == 1

    assert client.delete(URL, headers=other).status_code == 204
    assert saved(client, mine) == CART
    assert client.delete(URL, headers=mine).status_code == 204
    assert saved(client, mine) is None


def test_creating_an_order_deletes_only_the_cashiers_cart(
    client, db, cashier, make_user, headers, order
):
    mine, other = headers(cashier), headers(make_user("sok", "cashier"))
    for auth in (mine, other):
        client.put(URL, json={"data": CART}, headers=auth)
    retry = mine | {"Idempotency-Key": "k1"}
    assert client.post("/api/orders", json=order, headers=retry).status_code == 201
    assert saved(client, mine) is None
    assert saved(client, other) == CART

    # The answer got lost, so the POS saved the cart again and repeats the same order.
    client.put(URL, json={"data": CART}, headers=mine)
    assert client.post("/api/orders", json=order, headers=retry).status_code == 201
    assert saved(client, mine) is None
    assert db.query(Order).count() == 1


def test_a_refused_order_keeps_the_cart(client, cashier, headers, order):
    auth = headers(cashier)
    client.put(URL, json={"data": CART}, headers=auth)
    order["discount_amount"] = "99"
    assert client.post("/api/orders", json=order, headers=auth).status_code == 400
    assert saved(client, auth) == CART


@pytest.mark.parametrize(
    "data", [None, [], {"name": "a\u0000"}, {"name": "x" * 1_000_001}]
)
def test_a_cart_that_cannot_be_stored_is_refused(client, cashier, headers, data):
    assert (
        client.put(URL, json={"data": data}, headers=headers(cashier)).status_code
        == 422
    )


def test_a_cart_needs_a_login(client):
    assert client.get(URL).status_code in (401, 403)
