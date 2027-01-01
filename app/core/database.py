import time
from collections.abc import Generator

from sqlalchemy import create_engine, event, exc
from sqlalchemy.orm import Session, sessionmaker
from starlette.requests import HTTPConnection

from app.core.config import get_settings

# A connection used this recently is trusted. Checking it costs a trip to the database.
CHECK_AFTER_SECONDS = 30

engine = create_engine(get_settings().database_url)
SessionLocal = sessionmaker(bind=engine, expire_on_commit=False)
# For requests that only read. Without a transaction, two trips to the database are saved.
ReadSession = sessionmaker(
    bind=engine.execution_options(isolation_level="AUTOCOMMIT"), expire_on_commit=False
)


@event.listens_for(engine, "checkin")
def _remember_use(_connection, record) -> None:
    record.info["used_at"] = time.monotonic()


@event.listens_for(engine, "checkout")
def _check_idle_connection(connection, record, _proxy) -> None:
    """Replaces a connection that the database closed while it was not used."""
    used_at = record.info.get("used_at")
    if used_at is None or time.monotonic() - used_at < CHECK_AFTER_SECONDS:
        return
    try:
        engine.dialect.do_ping(connection)
    except engine.dialect.dbapi.Error as error:
        # SQLAlchemy then opens a new connection and tries again.
        raise exc.DisconnectionError() from error


def get_db(request: HTTPConnection) -> Generator[Session, None, None]:
    reads = request.scope.get("method") in ("GET", "HEAD")
    with (ReadSession if reads else SessionLocal)() as session:
        yield session
