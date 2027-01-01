import uuid
from decimal import Decimal

import pytest

from app.models import Customer, Order

URL = "/api/customers"


@pytest.fixture
def admin(make_user):
    return make_user("boss", "admin")


@pytest.fixture
def admin_headers(admin, headers):
    return headers(admin)


@pytest.fixture
def create(client, admin_headers):
    def _create(**data):
        return client.post(URL, json={"name": "Dara"} | data, headers=admin_headers)

    return _create


def test_only_name_is_required(client, admin_headers, create):
    response = create(name="  Dara ")
    assert response.status_code == 201
    body = response.json()
    assert (body["name"], body["phone"], body["email"], body["notes"]) == (
        "Dara",
        None,
        None,
        None,
    )
    assert client.get(f"{URL}/{body['id']}", headers=admin_headers).json() == body


@pytest.mark.parametrize("phone", ["012345678", "012 345 678", "+85512345678"])
def test_local_and_international_phones(create, phone):
    assert create(phone=phone).json()["phone"] == phone


@pytest.mark.parametrize(
    "data",
    [
        {"name": "   "},
        {"name": None},
        {"name": "x" * 151},
        {"name": "nul\x00"},
        {"notes": "nul\x00"},
        {"phone": "call me"},
        {"phone": "1" * 31},
        {"email": "not-an-email"},
    ],
)
def test_invalid_input_is_rejected(client, admin_headers, create, data):
    assert create(**data).status_code == 422
    url = f"{URL}/{create().json()['id']}"
    response = client.put(url, json={"name": "Dara"} | data, headers=admin_headers)
    assert response.status_code == 422


def test_update_keeps_omitted_fields_and_clears_null(client, admin_headers, create):
    url = f"{URL}/{create(phone='012345678', notes='Less ice').json()['id']}"
    data = {"name": "Dara Sok", "notes": None}
    body = client.put(url, json=data, headers=admin_headers).json()
    assert (body["name"], body["phone"], body["notes"]) == (
        "Dara Sok",
        "012345678",
        None,
    )


def test_list_is_sorted_and_paginated(client, admin_headers, create):
    for name in ("Chan", "Alice", "Bopha"):
        create(name=name)
    body = client.get(f"{URL}?page=2&page_size=2", headers=admin_headers).json()
    assert (body["total"], body["page"], body["page_size"]) == (3, 2, 2)
    assert [customer["name"] for customer in body["items"]] == ["Chan"]


@pytest.mark.parametrize(
    ("query", "names"), [("ALI", ["Alice"]), ("99887", ["Bopha"]), ("%", []), ("_", [])]
)
def test_search(client, admin_headers, create, query, names):
    create(name="Alice")
    create(name="Bopha", phone="012998877")
    body = client.get(URL, params={"query": query}, headers=admin_headers).json()
    assert [customer["name"] for customer in body["items"]] == names
    assert body["total"] == len(names)


def test_search_rejects_nul(client, admin_headers):
    response = client.get(URL, params={"query": "a\x00"}, headers=admin_headers)
    assert response.status_code == 422


def _order(db, cashier, customer, number):
    order = Order(
        order_number=number,
        customer_id=customer and customer.id,
        customer_name=customer.name if customer else "Walk-in",
        cashier_id=cashier.id,
        order_type="takeaway",
        currency="USD",
        subtotal=Decimal("3.50"),
        total_amount=Decimal("3.50"),
    )
    db.add(order)
    db.commit()
    return order


def test_order_history(client, db, admin, admin_headers):
    dara, other = Customer(name="Dara"), Customer(name="Other")
    db.add_all([dara, other])
    db.commit()
    for number, customer in (("A1", dara), ("A2", dara), ("A3", other), ("A4", None)):
        _order(db, admin, customer, number)
    url = f"{URL}/{dara.id}"
    client.put(url, json={"name": "New name"}, headers=admin_headers)

    body = client.get(f"{url}/orders", headers=admin_headers).json()
    assert body["total"] == 2
    assert {order["order_number"] for order in body["items"]} == {"A1", "A2"}
    assert {order["customer_name"] for order in body["items"]} == {"Dara"}
    assert body["items"][0]["total_amount"] == "3.50"

    page = client.get(f"{url}/orders?page=2&page_size=1", headers=admin_headers).json()
    assert (page["total"], len(page["items"])) == (2, 1)


def test_delete_keeps_past_orders(client, db, admin, admin_headers):
    customer = Customer(name="Dara")
    db.add(customer)
    db.commit()
    order = _order(db, admin, customer, "A1")
    url = f"{URL}/{customer.id}"
    assert client.delete(url, headers=admin_headers).status_code == 204
    assert client.get(url, headers=admin_headers).status_code == 404
    db.refresh(order)
    assert (order.customer_id, order.customer_name) == (None, "Dara")


def test_unknown_customer_is_404(client, admin_headers):
    url = f"{URL}/{uuid.uuid4()}"
    for method, path in (("GET", url), ("GET", f"{url}/orders"), ("DELETE", url)):
        assert client.request(method, path, headers=admin_headers).status_code == 404
    assert client.put(url, json={"name": "A"}, headers=admin_headers).status_code == 404


def test_access(client, create, make_user, headers):
    url = f"{URL}/{create().json()['id']}"
    cashier = headers(make_user("dara", "cashier"))
    body = {"name": "A"}
    for method, path, cashier_status in (
        ("GET", URL, 200),
        ("GET", url, 200),
        ("GET", f"{url}/orders", 200),
        ("POST", URL, 403),
        ("PUT", url, 403),
        ("DELETE", url, 403),
    ):
        data = body if method in ("POST", "PUT") else None
        assert client.request(method, path, json=data).status_code == 401
        response = client.request(method, path, json=data, headers=cashier)
        assert response.status_code == cashier_status
