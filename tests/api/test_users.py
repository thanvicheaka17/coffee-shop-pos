import uuid

import pytest

NEW_PASSWORD = "another-password"


@pytest.fixture
def admin(make_user):
    return make_user("boss", "admin")


@pytest.fixture
def admin_headers(admin, headers):
    return headers(admin)


@pytest.fixture
def payload(role_id):
    def _payload(**changes):
        data = {
            "username": "sok",
            "name": "Sok",
            "email": "sok@example.com",
            "role_id": role_id("cashier"),
            "is_active": True,
        }
        return data | changes

    return _payload


def test_create_view_and_login(client, admin_headers, payload, login):
    response = client.post(
        "/api/users", json=payload(password=NEW_PASSWORD), headers=admin_headers
    )
    assert response.status_code == 201
    assert response.json()["role"]["slug"] == "cashier"
    assert "password" not in response.text
    assert login("sok", NEW_PASSWORD).status_code == 200

    url = f"/api/users/{response.json()['id']}"
    assert client.get(url, headers=admin_headers).json() == response.json()


def test_list_is_paginated(client, admin_headers, make_user):
    make_user("aaa")
    make_user("zzz")
    body = client.get("/api/users?page=2&page_size=2", headers=admin_headers).json()
    assert (body["total"], body["page"], body["page_size"]) == (3, 2, 2)
    assert [u["username"] for u in body["items"]] == ["zzz"]
    assert client.get("/api/users?page=0", headers=admin_headers).status_code == 422


def test_username_must_be_unique(client, admin_headers, payload, make_user):
    make_user("sok")
    other = make_user("other")
    created = client.post(
        "/api/users", json=payload(password=NEW_PASSWORD), headers=admin_headers
    )
    updated = client.put(
        f"/api/users/{other.id}", json=payload(), headers=admin_headers
    )
    assert [created.status_code, updated.status_code] == [409, 409]


@pytest.mark.parametrize(
    "changes",
    [
        {"username": " "},
        {"username": "has space"},
        {"name": ""},
        {"name": "nul\x00"},
        {"email": "not-an-email"},
        {"password": "short"},
        {"role_id": "abc"},
    ],
)
def test_invalid_input_is_rejected(client, admin_headers, payload, changes):
    data = payload(password=NEW_PASSWORD) | changes
    assert (
        client.post("/api/users", json=data, headers=admin_headers).status_code == 422
    )


def test_unknown_role_and_user(client, admin_headers, payload):
    data = payload(password=NEW_PASSWORD, role_id=str(uuid.uuid4()))
    assert (
        client.post("/api/users", json=data, headers=admin_headers).status_code == 400
    )
    url = f"/api/users/{uuid.uuid4()}"
    assert client.get(url, headers=admin_headers).status_code == 404
    assert client.put(url, json=payload(), headers=admin_headers).status_code == 404
    assert client.delete(url, headers=admin_headers).status_code == 404


def test_update_keeps_password_and_session(
    client, admin_headers, payload, make_user, headers, login
):
    user = make_user()
    user_headers = headers(user)
    response = client.put(
        f"/api/users/{user.id}", json=payload(), headers=admin_headers
    )
    assert response.status_code == 200
    assert response.json()["username"] == "sok"
    assert login("sok").status_code == 200
    assert client.get("/api/auth/me", headers=user_headers).status_code == 200


def test_new_password_signs_the_user_out(
    client, admin_headers, payload, make_user, headers, login
):
    user = make_user()
    user_headers = headers(user)
    data = payload(password=NEW_PASSWORD)
    assert (
        client.put(
            f"/api/users/{user.id}", json=data, headers=admin_headers
        ).status_code
        == 200
    )
    assert client.get("/api/auth/me", headers=user_headers).status_code == 401
    assert login("sok").status_code == 401
    assert login("sok", NEW_PASSWORD).status_code == 200


def test_delete_deactivates_and_reactivation_does_not_restore_sessions(
    client, admin_headers, payload, make_user, headers, login
):
    user = make_user()
    user_headers = headers(user)
    url = f"/api/users/{user.id}"
    assert client.delete(url, headers=admin_headers).status_code == 204
    assert client.get(url, headers=admin_headers).json()["is_active"] is False
    assert login().status_code == 401

    assert client.put(url, json=payload(), headers=admin_headers).status_code == 200
    assert client.get("/api/auth/me", headers=user_headers).status_code == 401
    assert login("sok").status_code == 200


def test_last_active_admin_is_protected(
    client, admin, admin_headers, payload, role_id, make_user
):
    make_user("inactive-admin", "admin", is_active=False)
    url = f"/api/users/{admin.id}"
    admin_role = role_id("admin")
    assert client.delete(url, headers=admin_headers).status_code == 409
    deactivate = payload(role_id=admin_role, is_active=False)
    assert client.put(url, json=deactivate, headers=admin_headers).status_code == 409
    assert client.put(url, json=payload(), headers=admin_headers).status_code == 409
    # Harmless edits still work, and so does removal once there is a second admin.
    rename = payload(role_id=admin_role, username="boss")
    assert client.put(url, json=rename, headers=admin_headers).status_code == 200
    make_user("second", "admin")
    assert client.delete(url, headers=admin_headers).status_code == 204


@pytest.mark.parametrize("resource", ["users", "roles"])
def test_cashier_gets_403_and_anonymous_gets_401(client, make_user, headers, resource):
    cashier = headers(make_user())
    item = f"/api/{resource}/{uuid.uuid4()}"
    calls = [("GET", f"/api/{resource}"), ("POST", f"/api/{resource}"), ("PUT", item)]
    if resource == "users":
        calls += [("GET", item), ("DELETE", item)]
    for method, url in calls:
        assert client.request(method, url, headers=cashier).status_code == 403
        assert client.request(method, url).status_code == 401


@pytest.fixture
def owner(db, make_user):
    user = make_user("owner", "admin")
    user.is_owner = True
    db.commit()
    return user


def test_only_the_default_admin_can_edit_their_account(
    client, admin_headers, payload, owner, headers, role_id, login
):
    url = f"/api/users/{owner.id}"
    data = payload(username="owner", role_id=role_id("admin"))
    for change in ({}, {"password": NEW_PASSWORD}, {"is_active": False}):
        assert (
            client.put(url, json=data | change, headers=admin_headers).status_code
            == 403
        )
    assert client.delete(url, headers=admin_headers).status_code == 409

    # Not even the default admin can change their role, or switch the account off.
    own = headers(owner)
    assert (
        client.put(
            url, json=data | {"role_id": role_id("cashier")}, headers=own
        ).status_code
        == 409
    )
    assert (
        client.put(url, json=data | {"is_active": False}, headers=own).status_code
        == 409
    )
    assert client.delete(url, headers=own).status_code == 409

    response = client.put(url, json=data | {"password": NEW_PASSWORD}, headers=own)
    assert (response.status_code, response.json()["is_owner"]) == (200, True)
    assert login("owner", NEW_PASSWORD).status_code == 200


def test_nobody_can_become_the_default_admin(client, admin_headers, payload):
    data = payload(password=NEW_PASSWORD, is_owner=True)
    assert (
        client.post("/api/users", json=data, headers=admin_headers).json()["is_owner"]
        is False
    )


def test_forgotten_password_of_the_default_admin(db, owner, login, client, headers):
    from app.reset_owner_password import reset_owner_password

    old_session = headers(owner)
    with pytest.raises(SystemExit):
        reset_owner_password(db, "short")
    assert reset_owner_password(db, NEW_PASSWORD) == "owner"
    db.commit()
    assert login("owner", NEW_PASSWORD).status_code == 200
    assert client.get("/api/auth/me", headers=old_session).status_code == 401
