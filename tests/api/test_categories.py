import uuid

import pytest

from app.models import Category, Product

URL = "/api/categories"


@pytest.fixture
def admin_headers(make_user, headers):
    return headers(make_user("boss", "admin"))


@pytest.fixture
def cashier_headers(make_user, headers):
    return headers(make_user("dara", "cashier"))


@pytest.fixture
def create(client, admin_headers):
    def _create(**data):
        return client.post(
            URL, json={"name": "Hot drinks"} | data, headers=admin_headers
        )

    return _create


def _names(response):
    return [category["name"] for category in response.json()["data"]["items"]]


def test_only_name_is_required(client, admin_headers, create):
    response = create(name="  Hot drinks ")
    assert response.status_code == 201
    body = response.json()
    assert body["name"] == "Hot drinks"
    assert body["slug"].startswith("hot-drinks-")
    assert (body["description"], body["sort_order"], body["is_active"]) == (
        None,
        0,
        True,
    )
    assert client.get(f"{URL}/{body['id']}", headers=admin_headers).json() == body


def test_create_saves_every_field(client, admin_headers, create):
    data = {
        "name": "Tea",
        "slug": "tea",
        "description": "Hot and iced",
        "sort_order": 5,
        "is_active": False,
    }
    body = create(**data).json()
    saved = client.get(f"{URL}/{body['id']}", headers=admin_headers).json()
    assert saved == data | {"id": body["id"]}


def test_generated_slugs_are_unique_and_fit(create):
    first, second = create(name="x" * 150), create(name="x" * 150)
    assert (first.status_code, second.status_code) == (201, 201)
    assert first.json()["slug"] != second.json()["slug"]


def test_duplicate_slug_is_409(client, admin_headers, create):
    create(slug="tea")
    assert create(slug="tea").status_code == 409
    url = f"{URL}/{create(slug='coffee').json()['id']}"
    assert (
        client.put(url, json={"slug": "tea"}, headers=admin_headers).status_code == 409
    )
    assert (
        client.put(url, json={"slug": "coffee"}, headers=admin_headers).status_code
        == 200
    )


@pytest.mark.parametrize(
    "data",
    [
        {"name": "  "},
        {"name": None},
        {"name": "x" * 151},
        {"name": "nul\x00"},
        {"slug": "Not A Slug"},
        {"slug": ""},
        {"sort_order": -1},
        {"sort_order": 2**31},
        {"sort_order": None},
        {"is_active": None},
    ],
)
def test_invalid_input_is_rejected(client, admin_headers, create, data):
    assert create(**data).status_code == 422
    url = f"{URL}/{create().json()['id']}"
    assert client.put(url, json=data, headers=admin_headers).status_code == 422


def test_update_keeps_omitted_fields_and_clears_null(client, admin_headers, create):
    before = create(slug="tea", description="Old", sort_order=2).json()
    url = f"{URL}/{before['id']}"
    changes = {"name": "Tea", "description": None, "is_active": False}
    response = client.put(url, json=changes, headers=admin_headers)
    assert response.status_code == 200
    assert client.get(url, headers=admin_headers).json() == before | changes


def test_list_is_sorted_filtered_and_paginated(client, admin_headers, create):
    create(name="A", sort_order=2)
    create(name="C", sort_order=1)
    create(name="B", sort_order=1, is_active=False)

    def get(**params):
        return client.get(URL, params=params, headers=admin_headers)

    assert _names(get()) == ["B", "C", "A"]
    assert _names(get(is_active=True)) == ["C", "A"]
    assert _names(get(is_active=False)) == ["B"]
    page = get(page=2, page_size=2)
    assert _names(page) == ["A"]
    assert page.json()["data"]["total"] == 3


@pytest.mark.parametrize(
    ("query", "names"), [("TEA", ["Iced tea"]), ("%", []), ("_", [])]
)
def test_search(client, admin_headers, create, query, names):
    create(name="Iced tea")
    create(name="Coffee")
    response = client.get(URL, params={"query": query}, headers=admin_headers)
    assert _names(response) == names


def test_delete_deactivates_and_keeps_products(client, db, admin_headers):
    category = Category(name="Tea", slug="tea")
    product = Product(name="Green tea", category=category)
    db.add(product)
    db.commit()
    url = f"{URL}/{category.id}"
    assert client.delete(url, headers=admin_headers).status_code == 204
    assert client.get(url, headers=admin_headers).json()["is_active"] is False
    db.refresh(product)
    assert (product.category_id, product.is_active) == (category.id, True)


def test_permanent_delete_needs_an_empty_category(client, db, admin_headers):
    category = Category(name="Tea", slug="tea")
    product = Product(name="Green tea", category=category)
    db.add(product)
    db.commit()
    url = f"{URL}/{category.id}"
    params = {"permanent": True}
    assert client.delete(url, params=params, headers=admin_headers).status_code == 409
    assert client.get(url, headers=admin_headers).status_code == 200
    db.delete(product)
    db.commit()
    assert client.delete(url, params=params, headers=admin_headers).status_code == 204
    assert client.get(url, headers=admin_headers).status_code == 404


def test_cashier_sees_only_active(client, create, cashier_headers):
    active = create(name="Active").json()
    hidden = create(name="Hidden", is_active=False).json()
    for params in ({}, {"is_active": False}):
        assert _names(client.get(URL, params=params, headers=cashier_headers)) == [
            "Active"
        ]
    assert (
        client.get(f"{URL}/{active['id']}", headers=cashier_headers).status_code == 200
    )
    assert (
        client.get(f"{URL}/{hidden['id']}", headers=cashier_headers).status_code == 404
    )


def test_unknown_category_is_404(client, admin_headers):
    url = f"{URL}/{uuid.uuid4()}"
    for method in ("GET", "DELETE"):
        assert client.request(method, url, headers=admin_headers).status_code == 404
    assert client.put(url, json={"name": "A"}, headers=admin_headers).status_code == 404


def test_only_managers_can_change(client, create, cashier_headers):
    url = f"{URL}/{create().json()['id']}"
    for method, path in (("POST", URL), ("PUT", url), ("DELETE", url)):
        data = None if method == "DELETE" else {"name": "A"}
        assert client.request(method, path, json=data).status_code == 401
        response = client.request(method, path, json=data, headers=cashier_headers)
        assert response.status_code == 403
    assert client.get(URL).status_code == 401
