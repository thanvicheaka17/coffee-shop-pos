from contextlib import contextmanager
from datetime import UTC, datetime

import pytest
from starlette.websockets import WebSocketDisconnect

from app.api.endpoints import live
from app.core.live import CHANNEL, announce_order_change, order_changes
from app.models import RefreshToken

URL = "/api/ws/dashboard"


@pytest.fixture(autouse=True)
def same_database_session(db, monkeypatch):
    @contextmanager
    def session():
        yield db

    monkeypatch.setattr(live, "SessionLocal", session)
    monkeypatch.setattr(live, "PAUSE_SECONDS", 0)


def publish(socket):
    socket.portal.call(order_changes.publish)


def test_sends_a_message_after_each_change(client, make_user, headers):
    with client.websocket_connect(
        URL, headers=headers(make_user("boss", "admin"))
    ) as socket:
        for _ in range(2):
            publish(socket)
            assert socket.receive_json() == {"type": "orders_changed"}


def test_needs_a_login_and_the_permissions(client, make_user, headers):
    cashier = headers(make_user("dara", "cashier"))
    for auth in (
        {},
        {"Authorization": "Bearer wrong"},
        {"Authorization": "Basic x"},
        cashier,
    ):
        with (
            pytest.raises(WebSocketDisconnect) as refused,
            client.websocket_connect(URL, headers=auth),
        ):
            pass
        assert refused.value.code == 1008


def test_closes_after_a_logout(client, db, make_user, headers):
    user = make_user("boss", "admin")
    with client.websocket_connect(URL, headers=headers(user)) as socket:
        db.query(RefreshToken).filter_by(user_id=user.id).update(
            {"revoked_at": datetime.now(UTC)}
        )
        db.commit()
        publish(socket)
        with pytest.raises(WebSocketDisconnect) as closed:
            socket.receive_json()
        assert closed.value.code == 1008


def test_the_database_announces_only_saved_changes(engine):
    import psycopg
    from sqlalchemy.orm import Session

    url = engine.url.set(drivername="postgresql").render_as_string(hide_password=False)
    with psycopg.connect(url, autocommit=True) as listener, Session(engine) as session:
        listener.execute(f"LISTEN {CHANNEL}")
        announce_order_change(session)
        session.rollback()
        assert list(listener.notifies(timeout=0.2)) == []
        announce_order_change(session)
        session.commit()
        assert len(list(listener.notifies(timeout=5, stop_after=1))) == 1
