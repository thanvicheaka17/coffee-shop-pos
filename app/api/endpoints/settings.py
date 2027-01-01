from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import get_current_user, require_permission
from app.permissions.definitions import Permission
from app.schemas.setting_schemas import (
    KhrPricesResponse,
    SettingResponse,
    SettingsUpdate,
    SettingValue,
    ShopSettings,
)
from app.services.setting_service import SettingService

Db = Annotated[Session, Depends(get_db)]

# Every signed-in user can read: the POS needs the currencies and the shop details.
can_manage = [Depends(require_permission(Permission.SETTINGS_MANAGE))]

router = APIRouter(
    prefix="/settings", tags=["Settings"], dependencies=[Depends(get_current_user)]
)


@router.get("", response_model=ShopSettings)
def get_settings(db: Db):
    return SettingService(db).get()


@router.put("", response_model=ShopSettings, dependencies=can_manage)
def update_settings(settings: SettingsUpdate, db: Db):
    return SettingService(db).update(settings)


@router.post(
    "/khr-prices",
    response_model=KhrPricesResponse,
    dependencies=[
        Depends(
            require_permission(
                Permission.SETTINGS_MANAGE,
                Permission.PRODUCTS_MANAGE,
                Permission.MODIFIERS_MANAGE,
            )
        )
    ],
)
def recalculate_khr_prices(db: Db):
    """Replace every KHR price of products, variants and modifiers: USD price times `khr_rate`."""
    return {"updated": SettingService(db).recalculate_khr_prices()}


@router.get("/{key}", response_model=SettingResponse)
def get_setting(key: str, db: Db):
    return SettingService(db).get_one(key)


@router.put("/{key}", response_model=SettingResponse, dependencies=can_manage)
def update_setting(key: str, setting: SettingValue, db: Db):
    return SettingService(db).update_one(key, setting.value)
