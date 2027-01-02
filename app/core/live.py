"""Tells open dashboards and POS screens that something they show was changed.

PostgreSQL passes the news on. It does so only once a transaction is committed, and it reaches every
API process, so this also works with more than one worker.
"""

import asyncio
import logging
from collections.abc import AsyncGenerator, Generator, Iterable
from contextlib import asynccontextmanager, contextmanager
from enum import StrEnum

import psycopg
from fastapi import FastAPI
from sqlalchemy import func, select
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core.config import get_settings


class Topic(StrEnum):
    """What changed. Also the name of the channel in PostgreSQL."""

    ORDERS = "orders_changed"
    # Announced by triggers in the database: see migration 0008.
    MENU = "menu_changed"
    CUSTOMERS = "customers_changed"


RETRY_SECONDS = 2
CHECK_SECONDS = 30

logger = logging.getLogger(__name__)


def announce_order_change(db: Session) -> None:
    """Part of the transaction of `db`: nothing is sent when that is rolled back."""
    db.execute(select(func.pg_notify(Topic.ORDERS.value, "")))


class Watcher:
    """Collects the topics that changed since they were last taken."""

    def __init__(self, topics: Iterable[Topic]) -> None:
        self._topics = frozenset(topics)
        self._changed: set[Topic] = set()
        self._event = asyncio.Event()

    def add(self, topic: Topic) -> None:
        if topic in self._topics:
            self._changed.add(topic)
            self._event.set()

    async def wait(self) -> None:
        await self._event.wait()

    def take(self) -> list[Topic]:
        changed = sorted(self._changed)
        self._changed.clear()
        self._event.clear()
        return changed


class Changes:
    def __init__(self) -> None:
        self._watchers: set[Watcher] = set()

    @contextmanager
    def watch(self, topics: Iterable[Topic]) -> Generator[Watcher, None, None]:
        watcher = Watcher(topics)
        self._watchers.add(watcher)
        try:
            yield watcher
        finally:
            self._watchers.discard(watcher)

    def publish(self, *topics: Topic) -> None:
        for watcher in self._watchers:
            for topic in topics:
                watcher.add(topic)

    async def listen(self) -> None:
        """Runs as long as the API. Connects again when the database was away."""
        url = make_url(get_settings().database_url).set(drivername="postgresql")
        while True:
            try:
                async with await psycopg.AsyncConnection.connect(
                    url.render_as_string(hide_password=False), autocommit=True
                ) as connection:
                    for topic in Topic:
                        await connection.execute(f"LISTEN {topic.value}")
                    # Something may have changed while nobody was listening.
                    self.publish(*Topic)
                    while True:
                        async for news in connection.notifies(timeout=CHECK_SECONDS):
                            self.publish(Topic(news.channel))
                        # Notices a connection that broke silently.
                        await connection.execute("SELECT 1")
            except psycopg.Error as error:
                logger.warning(
                    "Live updates lost the database: %s", type(error).__name__
                )
            await asyncio.sleep(RETRY_SECONDS)


changes = Changes()


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    listener = asyncio.create_task(changes.listen())
    try:
        yield
    finally:
        listener.cancel()
