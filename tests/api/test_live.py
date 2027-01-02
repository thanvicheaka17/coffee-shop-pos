from contextlib import contextmanager
from datetime import UTC, datetime

import pytest
from starlette.websockets import WebSocketDisconnect

from app.api.endpoints import live
from app.core.live import Topic, announce_order_change, changes
from app.models import Category, Customer, RefreshToken

URL = "/api/ws/dashboard"
POS_URL = "/api/ws/pos"


@pytest.fixture(autouse=True)
def same_database_session(db, monkeypatch):
    @contextmanager
    def session():
        yield db

    monkeypatch.setattr(live, "SessionLocal", session)
    monkeypatch.setattr(live, "PAUSE_SECONDS", 0)


def publish(socket, topic=Topic.ORDERS):
    socket.portal.call(changes.publish, topic)


def test_sends_a_message_after_each_change(client, make_user, headers):
    with client.websocket_connect(
        URL, headers=headers(make_user("boss", "admin"))
    ) as socket:
        for _ in range(2):
            publish(socket)
            assert socket.receive_json() == {"type": "orders_changed"}


def test_the_pos_hears_about_the_menu_and_customers_only(client, make_user, headers):
    auth = headers(make_user("dara", "cashier"))
    with client.websocket_connect(POS_URL, headers=auth) as socket:
        for topic in (Topic.ORDERS, Topic.MENU, Topic.CUSTOMERS):
            publish(socket, topic)
        heard = {socket.receive_json()["type"] for _ in range(2)}
        assert heard == {"menu_changed", "customers_changed"}
    with (
        pytest.raises(WebSocketDisconnect) as refused,
        client.websocket_connect(POS_URL),
    ):
        pass
    assert refused.value.code == 1008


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
        listener.execute(f"LISTEN {Topic.ORDERS.value}")
        announce_order_change(session)
        session.rollback()
        assert list(listener.notifies(timeout=0.2)) == []
        announce_order_change(session)
        session.commit()
        assert len(list(listener.notifies(timeout=5, stop_after=1))) == 1


def test_the_database_announces_the_menu_and_customers(engine):
    import psycopg
    from sqlalchemy import delete, update
    from sqlalchemy.orm import Session

    url = engine.url.set(drivername="postgresql").render_as_string(hide_password=False)
    with psycopg.connect(url, autocommit=True) as listener, Session(engine) as session:
        for topic in Topic:
            listener.execute(f"LISTEN {topic.value}")

        def heard():
            session.commit()
            # Everything of one transaction arrives together.
            return [news.channel for news in listener.notifies(timeout=0.5)]

        # Bulk statements count too, and one transaction is announced once.
        session.add(Category(name="Live", slug="live-test"))
        session.flush()
        session.execute(
            update(Category).where(Category.slug == "live-test").values(name="Tea")
        )
        assert heard() == [Topic.MENU]
        session.execute(delete(Category).where(Category.slug == "live-test"))
        assert heard() == [Topic.MENU]
        session.add(Customer(name="Live test"))
        assert heard() == [Topic.CUSTOMERS]
        session.execute(delete(Customer).where(Customer.name == "Live test"))
        assert heard() == [Topic.CUSTOMERS]
