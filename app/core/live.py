"""Tells open dashboards that an order was created or changed.

PostgreSQL passes the news on. It does so only once a transaction is committed, and it reaches every
API process, so this also works with more than one worker.
"""

import asyncio
import logging
from collections.abc import AsyncGenerator, Generator
from contextlib import asynccontextmanager, contextmanager

import psycopg
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core.config import get_settings

CHANNEL = "orders_changed"
RETRY_SECONDS = 2
CHECK_SECONDS = 30

logger = logging.getLogger(__name__)


def announce_order_change(db: Session) -> None:
    """Part of the transaction of `db`: nothing is sent when that is rolled back."""
    db.execute(select(func.pg_notify(CHANNEL, "")))


class OrderChanges:
    def __init__(self) -> None:
        self._watchers: set[asyncio.Event] = set()

    @contextmanager
    def watch(self) -> Generator[asyncio.Event, None, None]:
        """An event that is set after every change. Clear it before looking at the orders."""
        changed = asyncio.Event()
        self._watchers.add(changed)
        try:
            yield changed
        finally:
            self._watchers.discard(changed)

    def publish(self) -> None:
        for changed in self._watchers:
            changed.set()

    async def listen(self) -> None:
        """Runs as long as the API. Connects again when the database was away."""
        url = make_url(get_settings().database_url).set(drivername="postgresql")
        while True:
            try:
                async with await psycopg.AsyncConnection.connect(
                    url.render_as_string(hide_password=False), autocommit=True
                ) as connection:
                    await connection.execute(f"LISTEN {CHANNEL}")
                    # Something may have changed while nobody was listening.
                    self.publish()
                    while True:
                        async for _ in connection.notifies(timeout=CHECK_SECONDS):
                            self.publish()
                        # Notices a connection that broke silently.
                        await connection.execute("SELECT 1")
            except psycopg.Error as error:
                logger.warning(
                    "Live updates lost the database: %s", type(error).__name__
                )
            await asyncio.sleep(RETRY_SECONDS)


order_changes = OrderChanges()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    listener = asyncio.create_task(order_changes.listen())
    try:
        yield
    finally:
        listener.cancel()
