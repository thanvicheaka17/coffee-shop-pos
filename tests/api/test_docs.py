import runpy

import pytest
from fastapi.testclient import TestClient

from app.core.config import get_settings


@pytest.mark.parametrize(
    ("app_env", "status"), [("development", 200), ("production", 404)]
)
def test_docs_are_only_shown_in_development(monkeypatch, app_env, status):
    monkeypatch.setenv("APP_ENV", app_env)
    get_settings.cache_clear()
    try:
        # A fresh app: the one of the other tests was created with the settings of .env.
        client = TestClient(runpy.run_path("main.py")["app"])
    finally:
        get_settings.cache_clear()
    for path in ("/docs", "/redoc", "/openapi.json"):
        assert client.get(path).status_code == status
    assert client.get("/api/auth/me").status_code == 401
