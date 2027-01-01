import pytest

from app.core.config import Settings


@pytest.mark.parametrize("scheme", ["postgres", "postgresql", "postgresql+psycopg"])
def test_database_url_always_uses_psycopg(scheme):
    settings = Settings(database_url=f"{scheme}://user:secret@host:5432/shop")
    assert settings.database_url == "postgresql+psycopg://user:secret@host:5432/shop"
