import uuid
from datetime import timedelta

import jwt
import pytest

from app.core.security import create_access_token
from app.models import RefreshToken


def get_me(client, token):
    return client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})


def refresh(client, token):
    return client.post(
        "/api/auth/refresh", headers={"Authorization": f"Bearer {token}"}
    )


def logout(client, token):
    return client.post("/api/auth/logout", headers={"Authorization": f"Bearer {token}"})


def test_login_and_me(client, make_user, login):
    make_user()
    response = login()
    assert response.status_code == 200

    me = get_me(client, response.json()["access_token"])
    assert me.status_code == 200
    assert me.json()["username"] == "dara"
    assert me.json()["role"] == "cashier"
    assert "orders.create" in me.json()["permissions"]
    assert "password" not in me.text


def test_wrong_password_unknown_user_and_inactive_user_look_the_same(make_user, login):
    make_user()
    make_user("off", is_active=False)
    responses = [login(password="wrong"), login("nobody"), login("off")]
    assert [r.status_code for r in responses] == [401, 401, 401]
    assert len({r.text for r in responses}) == 1


def test_me_rejects_missing_and_malformed_token(client):
    assert client.get("/api/auth/me").status_code == 401
    assert get_me(client, "not-a-token").status_code == 401


def test_me_rejects_expired_token(client, make_user, make_token):
    token = make_token(make_user(), timedelta(seconds=-1))
    assert get_me(client, token).status_code == 401


def test_me_rejects_token_signed_with_another_key(client, make_user, make_token):
    claims = jwt.decode(make_token(make_user()), options={"verify_signature": False})
    assert (
        get_me(client, jwt.encode(claims, "x" * 64, algorithm="HS256")).status_code
        == 401
    )


def test_me_rejects_unknown_session(client, make_user):
    assert (
        get_me(client, create_access_token(make_user().id, uuid.uuid4())).status_code
        == 401
    )


def test_deactivated_user_loses_access_at_once(client, db, make_user, login):
    user = make_user()
    tokens = login().json()
    user.is_active = False
    db.commit()
    assert get_me(client, tokens["access_token"]).status_code == 401
    assert refresh(client, tokens["refresh_token"]).status_code == 401


def test_access_and_refresh_tokens_are_not_interchangeable(client, make_user, login):
    make_user()
    tokens = login().json()
    assert get_me(client, tokens["refresh_token"]).status_code == 401
    assert refresh(client, tokens["access_token"]).status_code == 401
    assert logout(client, tokens["refresh_token"]).status_code == 401


def test_refresh_returns_a_working_new_pair(client, make_user, login):
    make_user()
    old = login().json()
    response = refresh(client, old["refresh_token"])
    assert response.status_code == 200
    new = response.json()
    assert new["refresh_token"] != old["refresh_token"]
    assert get_me(client, new["access_token"]).status_code == 200
    assert refresh(client, new["refresh_token"]).status_code == 200


def test_reusing_a_refresh_token_ends_the_session(client, make_user, login):
    make_user()
    old = login().json()["refresh_token"]
    new = refresh(client, old).json()["refresh_token"]
    assert refresh(client, old).status_code == 401
    assert refresh(client, new).status_code == 401


def test_logout_ends_only_that_session_at_once(client, make_user, login):
    make_user()
    first, second = login().json(), login().json()
    assert logout(client, first["access_token"]).status_code == 200
    assert get_me(client, first["access_token"]).status_code == 401
    assert refresh(client, first["refresh_token"]).status_code == 401
    assert logout(client, first["access_token"]).status_code == 401
    assert get_me(client, second["access_token"]).status_code == 200
    assert refresh(client, second["refresh_token"]).status_code == 200


@pytest.mark.parametrize("path", ["logout", "refresh"])
def test_logout_and_refresh_require_a_token(client, path):
    assert client.post(f"/api/auth/{path}").status_code == 401


def test_expired_refresh_token_is_rejected(client, monkeypatch, make_user, login):
    from app.core.config import get_settings

    make_user()
    monkeypatch.setattr(get_settings(), "refresh_token_expire_days", -1)
    assert refresh(client, login().json()["refresh_token"]).status_code == 401


def test_login_removes_expired_sessions(db, monkeypatch, make_user, login):
    from app.core.config import get_settings

    make_user()
    with monkeypatch.context() as patch:
        patch.setattr(get_settings(), "refresh_token_expire_days", -1)
        login()
    login()
    assert db.query(RefreshToken).count() == 1


def test_login_with_missing_fields_returns_422(client):
    assert client.post("/api/auth/login", json={}).status_code == 422
