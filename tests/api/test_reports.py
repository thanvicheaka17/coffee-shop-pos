from datetime import UTC, datetime
from decimal import Decimal

import pytest

from app.models import Category, Order, OrderItem, Product

URL = "/api/reports/dashboard"


@pytest.fixture
def cashier(make_user):
    return make_user("dara", "cashier")


@pytest.fixture
def get(client, make_user, headers):
    admin = headers(make_user("boss", "admin"))
    return lambda **params: client.get(URL, params=params, headers=admin)


@pytest.fixture
def product(db):
    category = Category(name="Coffee", slug="coffee")
    products = {
        name: Product(name=name, category=category) for name in ("Latte", "Mocha")
    }
    db.add_all(products.values())
    db.commit()
    return products


@pytest.fixture
def sell(db, cashier, product):
    def _sell(
        when, total, *, currency="USD", status="completed", name="Latte", quantity=1
    ):
        number = f"T-{db.query(Order).count()}"
        amount = Decimal(total)
        order = Order(
            order_number=number,
            customer_name="Walk-in",
            cashier_id=cashier.id,
            order_type="takeaway",
            currency=currency,
            subtotal=amount,
            total_amount=amount,
            status=status,
            created_at=datetime.fromisoformat(when),
        )
        order.items = [
            OrderItem(
                product_id=product[name].id,
                product_name=name,
                unit_price=amount / quantity,
                quantity=quantity,
                subtotal=amount,
            )
        ]
        db.add(order)
        db.commit()

    return _sell


def test_totals_are_kept_apart_and_leave_out_cancelled(get, sell):
    # Phnom Penh is 7 hours ahead: the first is on 1 March there, the last on 4 March.
    sell("2026-02-28T17:00:00+00:00", "5.00", quantity=2)
    sell("2026-03-01T10:00:00+07:00", "2.50", name="Mocha", quantity=3)
    sell("2026-03-02T10:00:00+07:00", "8000", currency="KHR", status="pending")
    sell("2026-03-03T10:00:00+07:00", "99.00", status="cancelled", quantity=50)
    sell("2026-03-03T17:00:00+00:00", "40.00")
    sell("2026-02-27T10:00:00+07:00", "3.00")  # The period before

    body = get(date_from="2026-03-01", date_to="2026-03-03").json()
    assert (body["order_count"], body["today_count"], body["interval"]) == (4, 0, "day")
    assert body["status_counts"] == {
        "pending": 1, "preparing": 0, "ready": 0, "completed": 2, "cancelled": 1,
    }  # fmt: skip
    assert body["items_sold"] == 6
    assert (body["previous_order_count"], body["previous_items_sold"]) == (1, 1)
    assert [(p["all_orders"], p["items_sold"]) for p in body["points"]] == [
        (2, 5),
        (1, 1),
        (1, 0),
    ]
    usd, khr = body["currencies"]
    assert usd == {
        "currency": "USD",
        "order_count": 2,
        "sales_value": "7.50",
        "previous_sales_value": "3.00",
        "previous_order_count": 1,
        "cancelled_value": "99.00",
    }
    assert (khr["currency"], khr["sales_value"], khr["order_count"]) == (
        "KHR",
        "8000.00",
        1,
    )
    assert [(point["start"], point["sales_value"]) for point in body["points"]] == [
        ("2026-03-01T00:00:00", {"USD": "7.50", "KHR": "0.00"}),
        ("2026-03-02T00:00:00", {"USD": "0.00", "KHR": "8000.00"}),
        ("2026-03-03T00:00:00", {"USD": "0.00", "KHR": "0.00"}),
    ]
    top = [
        (item["name"], item["quantity"], item["item_value"])
        for item in body["top_products"]
    ]
    assert top == [
        ("Latte", 3, {"USD": "5.00", "KHR": "8000.00"}),
        ("Mocha", 3, {"USD": "2.50", "KHR": "0.00"}),
    ]
    assert len(body["recent_orders"]) == 4


@pytest.mark.parametrize(
    ("first", "last", "interval", "count"),
    [
        ("2026-03-04", "2026-03-04", "hour", 24),
        ("2026-03-01", "2026-03-31", "day", 31),
        ("2026-03-01", "2026-04-01", "week", 6),
        ("2025-11-15", "2026-06-02", "month", 8),
    ],
)
def test_every_order_has_its_place_in_the_chart(
    get, sell, first, last, interval, count
):
    sell(f"{first}T00:00:00+07:00", "1.00")
    sell(f"{last}T23:59:59+07:00", "2.00")
    body = get(date_from=first, date_to=last).json()
    assert (body["interval"], len(body["points"])) == (interval, count)
    assert sum(Decimal(point["sales_value"]["USD"]) for point in body["points"]) == 3


def test_default_period_and_invalid_dates(get, sell):
    sell(datetime.now(UTC).isoformat(), "1.00")
    body = get().json()
    assert (len(body["points"]), body["today_count"], body["order_count"]) == (7, 1, 1)
    for params in (
        {"date_from": "2026-03-02", "date_to": "2026-03-01"},
        {"date_from": "2020-01-01", "date_to": "2026-03-01"},
        {"date_from": "0001-01-01"},
        {"date_to": "soon"},
    ):
        assert get(**params).status_code == 422


def test_needs_permission(client, cashier, headers):
    assert client.get(URL, headers=headers(cashier)).status_code == 403
    assert client.get(URL).status_code == 401


def test_days_and_hours_follow_the_requested_time_zone(get, sell):
    sell(
        "2026-03-01T02:30:00+00:00", "5.00"
    )  # 9:30 in Phnom Penh, 21:30 the day before in New York

    def sales(**params):
        points = get(**params).json()["points"]
        return [p["start"] for p in points if p["order_count"]["USD"]]

    day = {"date_from": "2026-03-01", "date_to": "2026-03-01"}
    assert sales(**day) == ["2026-03-01T09:00:00"]
    assert sales(**day, timezone="America/New_York") == []
    before = {"date_from": "2026-02-28", "date_to": "2026-02-28"}
    assert sales(**before, timezone="America/New_York") == ["2026-02-28T21:00:00"]
    assert get(timezone="Nowhere").status_code == 422


def test_a_running_day_is_compared_with_the_same_part_of_the_day_before(
    get, sell, monkeypatch
):
    class Noon(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2026, 3, 2, 5, tzinfo=UTC)  # 12:00 in Phnom Penh

    monkeypatch.setattr("app.services.report_service.datetime", Noon)
    sell("2026-03-01T11:00:00+07:00", "2.00")
    sell("2026-03-01T13:00:00+07:00", "9.00")  # Later than now, so not compared yet
    body = get(date_from="2026-03-02", date_to="2026-03-02").json()
    assert body["currencies"][0]["previous_sales_value"] == "2.00"
    assert (body["previous_order_count"], body["previous_items_sold"]) == (1, 1)
