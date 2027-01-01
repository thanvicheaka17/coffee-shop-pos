from functools import lru_cache
from typing import Literal

from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # The API docs are only available in development. Without a value they stay hidden.
    app_env: Literal["development", "production"] = "production"

    database_url: str
    secret_key: SecretStr
    algorithm: str
    access_token_expire_minutes: int
    refresh_token_expire_days: int = 7

    # Only used by the seeder, to create the first admin.
    default_admin_email: str | None = None
    default_admin_password: SecretStr | None = None


@lru_cache
def get_settings() -> Settings:
    return Settings()
