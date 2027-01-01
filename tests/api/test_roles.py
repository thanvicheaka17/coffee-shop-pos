import uuid

import pytest


@pytest.fixture
def admin_headers(make_user, headers):
    return headers(make_user("boss", "admin"))


def create_role(client, headers, slug="barista", permissions=("orders.view",)):
    data = {"name": "Barista", "slug": slug, "permissions": list(permissions)}
    return client.post("/api/roles", json=data, headers=headers)


def test_create_and_list(client, admin_headers):
    response = create_role(
        client, admin_headers, permissions=["orders.view", "orders.view"]
    )
    assert response.status_code == 201
    assert response.json()["permissions"] == ["orders.view"]
    assert response.json()["is_system"] is False
    body = client.get("/api/roles", headers=admin_headers).json()
    assert body["total"] == 3
    assert [r["slug"] for r in body["items"]] == ["admin", "barista", "cashier"]


def test_slug_must_be_unique_and_valid(client, admin_headers):
    assert create_role(client, admin_headers, slug="cashier").status_code == 409
    assert create_role(client, admin_headers, slug="Not A Slug").status_code == 422


def test_unknown_permission_is_rejected(client, admin_headers, role_id):
    bad = ["orders.view", "everything"]
    assert create_role(client, admin_headers, permissions=bad).status_code == 422
    url = f"/api/roles/{role_id('cashier')}"
    data = {"name": "Cashier", "permissions": bad}
    assert client.put(url, json=data, headers=admin_headers).status_code == 422


def test_update_applies_to_staff_at_once(
    client, admin_headers, role_id, make_user, headers
):
    cashier = headers(make_user())
    data = {"name": "Till", "permissions": ["reports.view"]}
    url = f"/api/roles/{role_id('cashier')}"
    response = client.put(url, json=data, headers=admin_headers)
    assert response.status_code == 200
    assert response.json()["slug"] == "cashier"
    me = client.get("/api/auth/me", headers=cashier).json()
    assert me["permissions"] == ["reports.view"]


def test_admin_role_is_locked_and_unknown_role_is_404(client, admin_headers, role_id):
    data = {"name": "x", "permissions": []}
    admin_url = f"/api/roles/{role_id('admin')}"
    assert client.put(admin_url, json=data, headers=admin_headers).status_code == 409
    unknown_url = f"/api/roles/{uuid.uuid4()}"
    assert client.put(unknown_url, json=data, headers=admin_headers).status_code == 404


def test_manager_cannot_gain_more_access(
    client, admin_headers, role_id, make_user, headers
):
    managed = ["users.manage", "roles.manage", "orders.view"]
    manager_role = create_role(client, admin_headers, "manager", managed).json()["id"]
    helper_role = create_role(client, admin_headers, "helper", ["orders.view"]).json()[
        "id"
    ]
    boss = make_user("other-admin", "admin")
    manager = headers(make_user("manager", "manager"))

    def user(role):
        return {
            "username": "new",
            "name": "New",
            "email": None,
            "role_id": role,
            "is_active": True,
            "password": "long-enough",
        }

    def call(method, url, data=None):
        return client.request(method, url, json=data, headers=manager).status_code

    assert call("POST", "/api/users", user(role_id("admin"))) == 403
    assert call("PUT", f"/api/users/{boss.id}", user(helper_role)) == 403
    assert call("DELETE", f"/api/users/{boss.id}") == 403
    more = {"name": "M", "permissions": [*managed, "settings.manage"]}
    assert call("PUT", f"/api/roles/{manager_role}", more) == 403
    assert call("POST", "/api/roles", more | {"slug": "super"}) == 403
    assert call("POST", "/api/users", user(helper_role)) == 201


def test_delete(client, db, admin_headers, role_id, make_user, headers):
    def delete(role, as_headers=admin_headers):
        return client.delete(f"/api/roles/{role}", headers=as_headers).status_code

    unused = create_role(client, admin_headers, "unused").json()["id"]
    assert delete(unused) == 204
    db.rollback()  # Drops anything the endpoint forgot to commit.
    slugs = [
        r["slug"]
        for r in client.get("/api/roles", headers=admin_headers).json()["items"]
    ]
    assert slugs == ["admin", "cashier"]
    assert delete(unused) == 404

    assert delete(role_id("cashier")) == 409

    in_use = create_role(client, admin_headers, "in-use").json()["id"]
    make_user("sok", "in-use", is_active=False)
    assert delete(in_use) == 409

    create_role(client, admin_headers, "manager", ["roles.manage"])
    manager = headers(make_user("manager", "manager"))
    stronger = create_role(client, admin_headers, "stronger", ["reports.view"]).json()[
        "id"
    ]
    assert delete(stronger, manager) == 403
    assert delete(stronger, headers(make_user())) == 403
