"""Tests use a separate "<database>_test" database, never the one in DATABASE_URL.

It is created automatically. Every test runs in a transaction that is rolled back.
"""

import os
import uuid
from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.orm import Session

from app.core.config import get_settings

_dev_url = make_url(get_settings().database_url)
_test_url = _dev_url.set(database=f"{_dev_url.database}_test")

# Runs before any test module imports the app, so the app's own engine uses the test database.
os.environ["DATABASE_URL"] = _test_url.render_as_string(hide_password=False)
get_settings.cache_clear()

PASSWORD = "correct-password"


@pytest.fixture(scope="session")
def engine():
    from alembic import command
    from alembic.config import Config

    admin = create_engine(_dev_url, isolation_level="AUTOCOMMIT")
    with admin.connect() as connection:
        exists = connection.scalar(
            text("SELECT 1 FROM pg_database WHERE datname = :name"),
            {"name": _test_url.database},
        )
        if not exists:
            connection.execute(text(f'CREATE DATABASE "{_test_url.database}"'))
    admin.dispose()

    command.upgrade(Config("alembic.ini"), "head")
    engine = create_engine(_test_url)
    yield engine
    engine.dispose()


@pytest.fixture
def db(engine):
    from app.seeders.role_seeder import seed_roles

    with engine.connect() as connection:
        transaction = connection.begin()
        # commit() inside the app only ends a savepoint, so the rollback below undoes it.
        with Session(
            connection, expire_on_commit=False, join_transaction_mode="create_savepoint"
        ) as session:
            seed_roles(session)
            session.commit()
            yield session
        transaction.rollback()


@pytest.fixture
def client(db):
    from fastapi.testclient import TestClient

    from app.core.database import get_db
    from main import app

    app.dependency_overrides[get_db] = lambda: db
    yield TestClient(app)
    app.dependency_overrides.clear()


@pytest.fixture
def make_user(db):
    from app.core.security import hash_password
    from app.models import Role, User

    def _make_user(
        username: str = "dara", role: str = "cashier", *, is_active: bool = True
    ):
        user = User(
            role=db.scalars(select(Role).where(Role.slug == role)).one(),
            name=username.title(),
            username=username,
            password_hash=hash_password(PASSWORD),
            is_active=is_active,
        )
        db.add(user)
        db.commit()
        return user

    return _make_user


@pytest.fixture
def make_token(db):
    from app.core.security import create_access_token
    from app.models import RefreshToken

    def _make_token(user, expires_delta: timedelta | None = None) -> str:
        session = RefreshToken(
            user=user,
            jti=uuid.uuid4(),
            expires_at=datetime.now(UTC) + timedelta(days=1),
        )
        db.add(session)
        db.commit()
        return create_access_token(user.id, session.id, expires_delta)

    return _make_token


@pytest.fixture
def login(client):
    def _login(username: str = "dara", password: str = PASSWORD):
        return client.post(
            "/api/auth/login", json={"username": username, "password": password}
        )

    return _login


@pytest.fixture
def headers(make_token):
    def _headers(user) -> dict[str, str]:
        return {"Authorization": f"Bearer {make_token(user)}"}

    return _headers


@pytest.fixture
def role_id(db):
    from app.models import Role

    def _role_id(slug: str) -> str:
        return str(db.scalars(select(Role.id).where(Role.slug == slug)).one())

    return _role_id
