import uuid
from datetime import UTC, datetime
from decimal import Decimal

import pytest

from app.models import (
    Category,
    Customer,
    Order,
    OrderItem,
    OrderItemModifier,
    OrderStatusHistory,
    Product,
    Role,
)

URL = "/api/orders"


@pytest.fixture
def cashier(make_user):
    return make_user("dara", "cashier")


@pytest.fixture
def admin(make_user):
    return make_user("boss", "admin")


@pytest.fixture
def cashier_headers(cashier, headers):
    return headers(cashier)


@pytest.fixture
def admin_headers(admin, headers):
    return headers(admin)


@pytest.fixture
def make_order(db, cashier):
    def _make_order(number="ORD-1", **data):
        values = {
            "order_number": number,
            "customer_name": "Walk-in",
            "cashier_id": cashier.id,
            "order_type": "takeaway",
            "currency": "USD",
            "subtotal": Decimal("5.00"),
            "total_amount": Decimal("5.00"),
        }
        order = Order(**values | data)
        db.add(order)
        db.commit()
        return order

    return _make_order


@pytest.fixture
def numbers(client, cashier_headers):
    def _numbers(**params):
        response = client.get(URL, params=params, headers=cashier_headers)
        assert response.status_code == 200, response.text
        return [order["order_number"] for order in response.json()["data"]["items"]]

    return _numbers


# Listing


def test_list_is_newest_first_and_paginated(
    client, make_order, cashier, cashier_headers
):
    for day in (2, 3, 1):
        make_order(f"ORD-{day}", created_at=datetime(2026, 1, day, tzinfo=UTC))

    def get(**params):
        return client.get(URL, params=params, headers=cashier_headers).json()["data"]

    assert [order["order_number"] for order in get()["items"]] == [
        "ORD-3",
        "ORD-2",
        "ORD-1",
    ]
    page = get(page=2, page_size=2)
    assert (page["total"], page["page"], page["page_size"]) == (3, 2, 2)
    order = page["items"][0]
    assert (order["order_number"], order["total_amount"]) == ("ORD-1", "5.00")
    assert order["cashier"] == {"id": str(cashier.id), "name": "Dara"}


def test_filters(db, make_order, numbers, admin):
    customer = Customer(name="Sok")
    db.add(customer)
    db.commit()
    make_order("A")
    make_order("B", status="ready", order_type="dine_in")
    make_order("C", currency="KHR", cashier_id=admin.id)
    make_order("D", customer_id=customer.id, customer_name="Sok", status="ready")
    assert numbers(status="ready", order_type="dine_in") == ["B"]
    assert sorted(numbers(status="ready")) == ["B", "D"]
    assert numbers(currency="KHR") == ["C"]
    assert numbers(cashier_id=str(admin.id)) == ["C"]
    assert numbers(customer_id=str(customer.id)) == ["D"]
    assert numbers(status="cancelled") == []


def test_search(make_order, numbers):
    make_order("ORD-000012", customer_name="Bopha")
    make_order("ORD-000345", customer_name="100% Sok")
    assert numbers(query="0012") == ["ORD-000012"]
    assert numbers(query="ord-000345") == ["ORD-000345"]
    assert numbers(query="BOPHA") == ["ORD-000012"]
    assert numbers(query="%") == ["ORD-000345"]
    assert numbers(query="_") == []


def test_date_range(make_order, numbers):
    # Midnight on 2 January in Phnom Penh is 17:00 on 1 January in UTC.
    make_order("before", created_at=datetime(2026, 1, 1, 16, 59, tzinfo=UTC))
    make_order("start", created_at=datetime(2026, 1, 1, 17, tzinfo=UTC))
    make_order("end", created_at=datetime(2026, 1, 2, 17, tzinfo=UTC))
    start, end = "2026-01-02T00:00:00+07:00", "2026-01-03T00:00:00+07:00"
    assert numbers(date_from=start, date_to=end) == ["start"]
    assert numbers(date_from=start) == ["end", "start"]
    assert numbers(date_to=start) == ["before"]


@pytest.mark.parametrize(
    "params",
    [
        {"status": "paid"},
        {"order_type": "delivery"},
        {"currency": "EUR"},
        {"cashier_id": "me"},
        {"date_from": "yesterday"},
        {"date_from": "2026-01-01T00:00:00"},
    ],
)
def test_invalid_filters_are_rejected(client, cashier_headers, params):
    assert client.get(URL, params=params, headers=cashier_headers).status_code == 422


# Details


def test_details_show_snapshots_and_history(
    client, db, make_order, cashier, cashier_headers
):
    product = Product(name="Latte", category=Category(name="Hot", slug="hot"))
    db.add(product)
    db.commit()
    order = make_order(
        notes="Table 4",
        items=[
            OrderItem(
                product_id=product.id,
                product_name=name,
                unit_price=Decimal("2.50"),
                quantity=1,
                subtotal=Decimal("2.50"),
                sort_order=position,
                modifiers=[
                    OrderItemModifier(modifier_name="Oat", additional_price=Decimal(0))
                ],
            )
            for position, name in ((1, "Second"), (0, "First"))
        ],
        status_history=[
            OrderStatusHistory(new_status="pending", changed_by=cashier.id)
        ],
    )
    product.name = "Renamed"
    db.commit()

    response = client.get(f"{URL}/{order.id}", headers=cashier_headers)
    assert response.status_code == 200
    body = response.json()
    assert (body["order_number"], body["notes"]) == ("ORD-1", "Table 4")
    assert [item["product_name"] for item in body["items"]] == ["First", "Second"]
    assert body["items"][0]["modifiers"][0]["modifier_name"] == "Oat"
    (change,) = body["status_history"]
    assert change.pop("created_at")
    assert change == {
        "old_status": None,
        "new_status": "pending",
        "changed_by": {"id": str(cashier.id), "name": "Dara"},
        "notes": None,
    }


# Status


def _change(client, headers, order, status, **data):
    if status == "cancelled":
        body = {"reason": "Customer left"} | data
        return client.post(f"{URL}/{order.id}/cancel", json=body, headers=headers)
    body = {"status": status} | data
    return client.patch(f"{URL}/{order.id}/status", json=body, headers=headers)


def test_normal_workflow_is_recorded(client, make_order, cashier, cashier_headers):
    order = make_order()
    for status in ("preparing", "ready", "completed"):
        response = _change(
            client, cashier_headers, order, status, notes=f"now {status}"
        )
        assert (response.status_code, response.json()["status"]) == (200, status)
    history = response.json()["status_history"]
    assert {(h["old_status"], h["new_status"], h["notes"]) for h in history} == {
        ("pending", "preparing", "now preparing"),
        ("preparing", "ready", "now ready"),
        ("ready", "completed", "now completed"),
    }
    assert {h["changed_by"]["id"] for h in history} == {str(cashier.id)}


ALLOWED = {
    ("pending", "preparing"),
    ("preparing", "ready"),
    ("ready", "completed"),
    ("pending", "cancelled"),
    ("preparing", "cancelled"),
    ("ready", "cancelled"),
}


@pytest.mark.parametrize("new", ["preparing", "ready", "completed", "cancelled"])
@pytest.mark.parametrize(
    "old", ["pending", "preparing", "ready", "completed", "cancelled"]
)
def test_every_transition(client, db, make_order, admin_headers, old, new):
    order = make_order(status=old)
    response = _change(client, admin_headers, order, new)
    db.refresh(order)
    changes = db.query(OrderStatusHistory).filter_by(order_id=order.id).count()
    if (old, new) in ALLOWED:
        assert (response.status_code, order.status, changes) == (200, new, 1)
    else:
        assert (response.status_code, order.status, changes) == (409, old, 0)


def test_cancel_keeps_the_order_and_reason(
    client, make_order, numbers, admin, admin_headers
):
    order = make_order()
    body = _change(
        client, admin_headers, order, "cancelled", reason=" Wrong drink "
    ).json()
    assert (body["status"], body["total_amount"]) == ("cancelled", "5.00")
    (change,) = body["status_history"]
    assert (change["notes"], change["changed_by"]["id"]) == (
        "Wrong drink",
        str(admin.id),
    )
    assert numbers(status="cancelled") == ["ORD-1"]


@pytest.mark.parametrize("body", [{}, {"reason": None}, {"reason": "  "}])
def test_cancel_needs_a_reason(client, db, make_order, admin_headers, body):
    order = make_order()
    response = client.post(f"{URL}/{order.id}/cancel", json=body, headers=admin_headers)
    assert response.status_code == 422
    db.refresh(order)
    assert order.status == "pending"


@pytest.mark.parametrize("status", ["cancelled", "pending", "paid", None])
def test_status_endpoint_rejects_other_values(
    client, make_order, admin_headers, status
):
    """Cancelling this way would skip the reason and the orders.cancel permission."""
    response = client.patch(
        f"{URL}/{make_order().id}/status",
        json={"status": status},
        headers=admin_headers,
    )
    assert response.status_code == 422


# Access


def test_unknown_order_is_404(client, admin_headers):
    url = f"{URL}/{uuid.uuid4()}"
    for method, path, data in (
        ("GET", url, None),
        ("PATCH", f"{url}/status", {"status": "ready"}),
        ("POST", f"{url}/cancel", {"reason": "A"}),
    ):
        response = client.request(method, path, json=data, headers=admin_headers)
        assert response.status_code == 404


def test_access(client, db, make_order, make_user, headers, cashier_headers):
    db.add(Role(name="Creator", slug="creator", permissions=["orders.create"]))
    db.commit()
    creator = headers(make_user("cr", "creator"))
    url = f"{URL}/{make_order().id}"
    for method, path, data, cashier_status in (
        ("GET", URL, None, 200),
        ("GET", url, None, 200),
        ("PATCH", f"{url}/status", {"status": "preparing"}, 200),
        ("POST", f"{url}/cancel", {"reason": "A"}, 403),
    ):
        assert client.request(method, path, json=data).status_code == 401
        assert (
            client.request(method, path, json=data, headers=creator).status_code == 403
        )
        response = client.request(method, path, json=data, headers=cashier_headers)
        assert response.status_code == cashier_status
    assert client.delete(url, headers=cashier_headers).status_code == 405
