import uuid
from decimal import Decimal

import pytest
from fastapi import HTTPException

from app.models import Category, Modifier, ModifierGroup, Product, ProductModifierGroup
from app.services.modifier_service import ModifierService

GROUPS = "/api/modifier-groups"
MODIFIERS = "/api/modifiers"


@pytest.fixture
def admin_headers(make_user, headers):
    return headers(make_user("boss", "admin"))


@pytest.fixture
def cashier_headers(make_user, headers):
    return headers(make_user("dara", "cashier"))


@pytest.fixture
def call(client, admin_headers):
    def _call(method, url, data=None, **params):
        return client.request(
            method, url, json=data, params=params, headers=admin_headers
        )

    return _call


@pytest.fixture
def make_group(db):
    """Create a group directly. Options starting with "-" are inactive."""

    def _make_group(name="Milk", *options, **data):
        group = ModifierGroup(**{"name": name, "selection_type": "multiple"} | data)
        group.modifiers = [
            Modifier(
                name=option.removeprefix("-"),
                is_active=not option.startswith("-"),
                additional_price_usd=Decimal("0.50"),
                additional_price_khr=Decimal(2000),
            )
            for option in options
        ]
        db.add(group)
        db.commit()
        return group

    return _make_group


@pytest.fixture
def product(db):
    product = Product(name="Latte", category=Category(name="Hot", slug="hot"))
    db.add(product)
    db.commit()
    return product


@pytest.fixture
def assign(db, product):
    def _assign(*groups):
        for position, group in enumerate(groups):
            db.add(
                ProductModifierGroup(
                    product_id=product.id,
                    modifier_group_id=group.id,
                    sort_order=position,
                )
            )
        db.commit()

    return _assign


def _names(response):
    return [item["name"] for item in response.json()["data"]["items"]]


# Groups


def test_create_group(call):
    response = call(
        "POST", GROUPS, {"name": " Toppings ", "selection_type": "multiple"}
    )
    assert response.status_code == 201
    body = response.json()
    assert body.pop("id")
    assert body == {
        "name": "Toppings",
        "selection_type": "multiple",
        "min_selection": 0,
        "max_selection": None,
        "is_required": False,
        "is_active": True,
    }


@pytest.mark.parametrize(
    "data",
    [
        {"name": "  "},
        {"name": None},
        {"name": "x" * 151},
        {"name": "nul\x00"},
        {"selection_type": "many"},
        {"selection_type": None},
        {"min_selection": -1},
        {"min_selection": None},
        {"max_selection": 0},
        {"max_selection": 2**31},
        {"min_selection": 3, "max_selection": 2},
        {"is_required": True},
        {"selection_type": "single", "max_selection": 2},
        {"selection_type": "single", "min_selection": 2},
        {"is_active": None},
    ],
)
def test_invalid_group_is_rejected(call, make_group, data):
    body = {"name": "Milk", "selection_type": "multiple"} | data
    assert call("POST", GROUPS, body).status_code == 422
    assert call("PUT", f"{GROUPS}/{make_group().id}", data).status_code == 422


def test_group_update_checks_the_combined_result(call, make_group):
    url = f"{GROUPS}/{make_group(min_selection=2, max_selection=3).id}"
    assert call("PUT", url, {"max_selection": 1}).status_code == 422
    assert call("PUT", url, {"selection_type": "single"}).status_code == 422
    body = call("PUT", url, {"max_selection": None, "is_required": True}).json()
    assert (body["min_selection"], body["max_selection"], body["is_required"]) == (
        2,
        None,
        True,
    )


def test_group_update_does_not_reactivate(call, make_group):
    body = call(
        "PUT", f"{GROUPS}/{make_group(is_active=False).id}", {"name": "Ice"}
    ).json()
    assert (body["name"], body["is_active"]) == ("Ice", False)


def test_list_groups(call, make_group):
    make_group("Sugar")
    make_group("Ice")
    make_group("Old", is_active=False)
    assert _names(call("GET", GROUPS)) == ["Ice", "Old", "Sugar"]
    assert _names(call("GET", GROUPS, is_active=True)) == ["Ice", "Sugar"]
    assert _names(call("GET", GROUPS, is_active=False)) == ["Old"]
    assert _names(call("GET", GROUPS, query="SUG")) == ["Sugar"]
    assert _names(call("GET", GROUPS, query="%")) == []
    page = call("GET", GROUPS, page=2, page_size=2)
    assert (_names(page), page.json()["data"]["total"]) == (["Sugar"], 3)


# Modifiers


def test_create_update_and_deactivate_modifier(call, make_group):
    group = make_group()
    url = f"{GROUPS}/{group.id}/modifiers"
    data = {
        "name": "Oat",
        "additional_price_usd": "0.50",
        "additional_price_khr": "2000.00",
    }
    response = call("POST", url, data)
    assert response.status_code == 201
    created = response.json()
    assert created == data | {
        "id": created["id"],
        "modifier_group_id": str(group.id),
        "is_active": True,
    }

    modifier_url = f"{MODIFIERS}/{created['id']}"
    updated = call("PUT", modifier_url, {"additional_price_usd": "0.75"}).json()
    assert updated == created | {"additional_price_usd": "0.75"}
    assert call("DELETE", modifier_url).status_code == 204
    assert call("GET", url).json()["data"]["items"] == [updated | {"is_active": False}]


@pytest.mark.parametrize(
    "data",
    [
        {"name": " "},
        {"name": "x" * 151},
        {"additional_price_usd": "-0.01"},
        {"additional_price_khr": "-1"},
        {"additional_price_usd": "0.001"},
        {"additional_price_usd": "1234567890123"},
        {"additional_price_khr": None},
        {"is_active": None},
    ],
)
def test_invalid_modifier_is_rejected(call, make_group, data):
    group = make_group("Milk", "Oat")
    body = {
        "name": "Soy",
        "additional_price_usd": "0",
        "additional_price_khr": "0",
    } | data
    assert call("POST", f"{GROUPS}/{group.id}/modifiers", body).status_code == 422
    assert call("PUT", f"{MODIFIERS}/{group.modifiers[0].id}", data).status_code == 422


def test_modifier_needs_both_prices(call, make_group):
    data = {"name": "Soy", "additional_price_usd": "0"}
    assert (
        call("POST", f"{GROUPS}/{make_group().id}/modifiers", data).status_code == 422
    )


def test_list_modifiers_of_one_group(call, make_group):
    make_group("Other", "Lemon")
    url = f"{GROUPS}/{make_group('Milk', 'Soy', 'Oat', '-Old').id}/modifiers"
    assert _names(call("GET", url)) == ["Oat", "Old", "Soy"]
    assert _names(call("GET", url, is_active=True)) == ["Oat", "Soy"]


# Products


def test_assign_groups_replaces_and_orders(call, make_group, product):
    first, second, third = make_group("A", "a1"), make_group("B"), make_group("C")
    url = f"/api/products/{product.id}"
    for groups in ([first, second], [third, first], [first, third], []):
        ids = [str(group.id) for group in groups]
        response = call("PUT", f"{url}/modifier-groups", {"group_ids": ids})
        assert response.status_code == 200
        assert [group["id"] for group in response.json()] == ids
        assert call("GET", f"{url}/modifiers").json() == response.json()


def test_assign_rejects_bad_groups(call, db, make_group, product):
    url = f"/api/products/{product.id}/modifier-groups"
    kept = make_group("Kept")
    inactive = make_group("Off", is_active=False)
    good = str(kept.id)
    assert call("PUT", url, {"group_ids": [good]}).status_code == 200
    for ids, expected in (
        ([good, good], 422),
        ([str(uuid.uuid4())], 404),
        ([str(inactive.id)], 400),
    ):
        assert call("PUT", url, {"group_ids": ids}).status_code == expected
    db.expire_all()
    assert [link.modifier_group_id for link in product.modifier_group_links] == [
        kept.id
    ]

    # Deactivating an assigned group does not block later changes to the product's list.
    assert call("DELETE", f"{GROUPS}/{good}").status_code == 204
    assert call("PUT", url, {"group_ids": [good]}).status_code == 200


def test_product_options_hide_inactive(
    client, db, call, make_group, product, assign, cashier_headers
):
    assign(
        make_group("Milk", "Soy", "Oat", "-Old"),
        make_group("Off", "X", is_active=False),
    )
    url = f"/api/products/{product.id}/modifiers"

    def options(response):
        return [
            (g["name"], [m["name"] for m in g["modifiers"]]) for g in response.json()
        ]

    active = [("Milk", ["Oat", "Soy"])]
    assert options(client.get(url, headers=cashier_headers)) == active
    assert options(call("GET", url, is_active=True)) == active
    assert options(call("GET", url)) == [
        ("Milk", ["Oat", "Old", "Soy"]),
        ("Off", ["X"]),
    ]

    product.is_active = False
    db.commit()
    assert client.get(url, headers=cashier_headers).status_code == 404


# Selection rules used by order creation


@pytest.mark.parametrize(
    ("rules", "count", "allowed"),
    [
        ({"selection_type": "single"}, 0, True),
        ({"selection_type": "single"}, 1, True),
        ({"selection_type": "single"}, 2, False),
        (
            {"selection_type": "single", "is_required": True, "min_selection": 1},
            0,
            False,
        ),
        ({"is_required": True, "min_selection": 2}, 1, False),
        ({"is_required": True, "min_selection": 2}, 2, True),
        ({"max_selection": 2}, 2, True),
        ({"max_selection": 2}, 3, False),
        ({}, 3, True),
        ({"min_selection": 2}, 0, True),
        ({"min_selection": 2}, 1, False),
        ({"is_required": True, "min_selection": 1, "is_active": False}, 0, True),
    ],
)
def test_selection_limits(db, make_group, product, assign, rules, count, allowed):
    group = make_group("Milk", "A", "B", "C", **rules)
    assign(group)
    ids = [modifier.id for modifier in group.modifiers[:count]]
    service = ModifierService(db)
    if allowed:
        assert {
            modifier.id for modifier in service.validate_selection(product, ids)
        } == set(ids)
    else:
        with pytest.raises(HTTPException) as error:
            service.validate_selection(product, ids)
        assert error.value.status_code == 400


def test_selection_must_be_available(db, make_group, product, assign):
    milk = make_group("Milk", "Oat", "-Old")
    off = make_group("Off", "X", is_active=False)
    unassigned = make_group("Other", "Y")
    assign(milk, off)
    oat, old = milk.modifiers
    for ids in (
        [old.id],
        [off.modifiers[0].id],
        [unassigned.modifiers[0].id],
        [uuid.uuid4()],
        [oat.id, oat.id],
    ):
        with pytest.raises(HTTPException) as error:
            ModifierService(db).validate_selection(product, ids)
        assert error.value.status_code == 400


def test_additional_price_follows_the_currency(make_group):
    modifier = make_group("Milk", "Oat").modifiers[0]
    assert modifier.additional_price("USD") == Decimal("0.50")
    assert modifier.additional_price("KHR") == Decimal(2000)


# Access


def test_cashier_sees_only_active(client, make_group, cashier_headers):
    group = make_group("Milk", "Oat", "-Old")
    hidden = make_group("Off", is_active=False)

    def get(url):
        return client.get(url, params={"is_active": False}, headers=cashier_headers)

    assert _names(get(GROUPS)) == ["Milk"]
    assert _names(get(f"{GROUPS}/{group.id}/modifiers")) == ["Oat"]
    assert get(f"{GROUPS}/{hidden.id}/modifiers").status_code == 404


def test_unknown_ids_are_404(call):
    unknown = uuid.uuid4()
    prices = {"additional_price_usd": "0", "additional_price_khr": "0"}
    for method, url, data in (
        ("PUT", f"{GROUPS}/{unknown}", {"name": "A"}),
        ("DELETE", f"{GROUPS}/{unknown}", None),
        ("GET", f"{GROUPS}/{unknown}/modifiers", None),
        ("POST", f"{GROUPS}/{unknown}/modifiers", {"name": "A"} | prices),
        ("PUT", f"{MODIFIERS}/{unknown}", {"name": "A"}),
        ("DELETE", f"{MODIFIERS}/{unknown}", None),
        ("GET", f"/api/products/{unknown}/modifiers", None),
        ("PUT", f"/api/products/{unknown}/modifier-groups", {"group_ids": []}),
    ):
        assert call(method, url, data).status_code == 404


def test_access(client, make_group, product, cashier_headers):
    group = make_group("Milk", "Oat")
    group_url = f"{GROUPS}/{group.id}"
    modifier_url = f"{MODIFIERS}/{group.modifiers[0].id}"
    product_url = f"/api/products/{product.id}"
    prices = {"additional_price_usd": "0", "additional_price_khr": "0"}
    for method, url, data, cashier_status in (
        ("GET", GROUPS, None, 200),
        ("GET", f"{group_url}/modifiers", None, 200),
        ("GET", f"{product_url}/modifiers", None, 200),
        ("POST", GROUPS, {"name": "A", "selection_type": "single"}, 403),
        ("PUT", group_url, {"name": "A"}, 403),
        ("DELETE", group_url, None, 403),
        ("POST", f"{group_url}/modifiers", {"name": "A"} | prices, 403),
        ("PUT", modifier_url, {"name": "A"}, 403),
        ("DELETE", modifier_url, None, 403),
        ("PUT", f"{product_url}/modifier-groups", {"group_ids": []}, 403),
    ):
        assert client.request(method, url, json=data).status_code == 401
        response = client.request(method, url, json=data, headers=cashier_headers)
        assert response.status_code == cashier_status
