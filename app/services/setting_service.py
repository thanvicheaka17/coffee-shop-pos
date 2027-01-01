import logging
from typing import Any

from fastapi.exceptions import RequestValidationError
from pydantic import ValidationError
from sqlalchemy.orm import Session

from app.core.exceptions import not_found, unprocessable
from app.repositories.setting_repository import SettingRepository
from app.schemas.setting_schemas import SettingsUpdate, ShopSettings

logger = logging.getLogger(__name__)


class SettingService:
    def __init__(self, db: Session):
        self.db = db
        self.repository = SettingRepository(db)

    def get(self) -> ShopSettings:
        """All settings. An unusable value in the database must not stop the shop from selling."""
        values = {}
        for key, value in self.repository.get_values().items():
            if key not in ShopSettings.model_fields:
                continue
            try:
                values[key] = getattr(SettingsUpdate.model_validate({key: value}), key)
            except ValidationError:
                logger.warning(
                    "Setting %s has an unusable value, using the default", key
                )
        return ShopSettings(**values)

    def get_one(self, key: str) -> dict[str, Any]:
        self._check_key(key)
        return {
            "key": key,
            "value": getattr(self.get(), key),
            "description": self._description(key),
        }

    def update(self, data: SettingsUpdate) -> ShopSettings:
        self.repository.lock()
        changes = data.model_dump(exclude_unset=True)
        settings = self.get().model_copy(update=changes)
        if settings.default_currency not in settings.supported_currencies:
            raise unprocessable("default_currency must be one of supported_currencies")
        for key, value in changes.items():
            self.repository.save(key, value, self._description(key))
        self.db.commit()
        return settings

    def recalculate_khr_prices(self) -> int:
        """Set every KHR price to its USD price times the rate, in whole 100 riel.

        A product or variant without one of the two prices is left alone.
        """
        updated = self.repository.recalculate_khr_prices(self.get().khr_rate)
        self.db.commit()
        return updated

    def update_one(self, key: str, value: Any) -> dict[str, Any]:
        self._check_key(key)
        try:
            data = SettingsUpdate.model_validate({key: value})
        except ValidationError as exc:
            errors = exc.errors(include_url=False, include_context=False)
            raise RequestValidationError(
                [
                    error | {"loc": ("body", "value", *error["loc"][1:])}
                    for error in errors
                ]
            ) from exc
        self.update(data)
        return self.get_one(key)

    @staticmethod
    def _check_key(key: str) -> None:
        if key not in ShopSettings.model_fields:
            raise not_found("Setting not found")

    @staticmethod
    def _description(key: str) -> str:
        return ShopSettings.model_fields[key].description
