"""Checks require_permission on a small test app, using the real seeded roles."""

import pytest
from fastapi import Depends, FastAPI
from fastapi.testclient import TestClient

from app.core.database import get_db
from app.core.dependencies import require_permission
from app.permissions.definitions import CASHIER_PERMISSIONS, Permission


@pytest.fixture
def request_as(db, make_token):
    app = FastAPI()
    app.dependency_overrides[get_db] = lambda: db
    for permission in Permission:
        app.get(
            f"/{permission.value}",
            dependencies=[Depends(require_permission(permission))],
        )(lambda: "ok")
    both = require_permission(Permission.ORDERS_VIEW, Permission.ORDERS_CANCEL)
    app.get("/both", dependencies=[Depends(both)])(lambda: "ok")
    client = TestClient(app)

    def _request(user, path):
        headers = {"Authorization": f"Bearer {make_token(user)}"} if user else {}
        return client.get(f"/{path}", headers=headers).status_code

    return _request


def test_admin_has_every_permission(request_as, make_user):
    admin = make_user("boss", "admin")
    assert {p: request_as(admin, p) for p in Permission} == dict.fromkeys(
        Permission, 200
    )


def test_cashier_gets_403_for_everything_else(request_as, make_user):
    cashier = make_user()
    expected = {p: 200 if p in CASHIER_PERMISSIONS else 403 for p in Permission}
    assert {p: request_as(cashier, p) for p in Permission} == expected


def test_every_listed_permission_is_required(request_as, make_user):
    assert request_as(make_user(), "both") == 403
    assert request_as(make_user("boss", "admin"), "both") == 200


def test_missing_token_is_401_not_403(request_as):
    assert request_as(None, "orders.view") == 401


def test_role_change_applies_to_existing_tokens(db, request_as, make_user):
    cashier = make_user()
    assert request_as(cashier, "reports.view") == 403
    cashier.role.permissions = [*cashier.role.permissions, "reports.view"]
    db.commit()
    assert request_as(cashier, "reports.view") == 200


def test_at_least_one_permission_must_be_given():
    with pytest.raises(ValueError):
        require_permission()
