import time

from sqlalchemy import text

from app.core.database import CHECK_AFTER_SECONDS, ReadSession, SessionLocal


def test_closed_idle_connection_is_replaced(engine):
    with SessionLocal() as session:
        pid = session.scalar(text("SELECT pg_backend_pid()"))
        record = session.connection().connection._connection_record
    with engine.connect() as other:  # The engine of the tests has connections of its own.
        other.execute(text("SELECT pg_terminate_backend(:pid)"), {"pid": pid})
    record.info["used_at"] = time.monotonic() - CHECK_AFTER_SECONDS - 1
    with SessionLocal() as session:
        assert session.scalar(text("SELECT pg_backend_pid()")) != pid


def test_read_sessions_do_not_change_normal_ones(engine):
    with ReadSession() as session:
        assert session.connection().connection.dbapi_connection.autocommit
    with SessionLocal() as session:
        assert not session.connection().connection.dbapi_connection.autocommit
