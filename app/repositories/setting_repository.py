from typing import Any

from sqlalchemy import case, func, select, text, update
from sqlalchemy.orm import Session, aliased

from app.models.modifier import Modifier
from app.models.product_price import ProductPrice
from app.models.setting import Setting


class SettingRepository:
    def __init__(self, db: Session):
        self.db = db

    def lock(self) -> None:
        """Make other changes of settings wait for this one. Reading is not blocked."""
        self.db.execute(text("LOCK TABLE settings IN SHARE ROW EXCLUSIVE MODE"))

    def get_values(self) -> dict[str, Any]:
        """The saved settings. One that was never saved is left out."""
        return {
            key: value
            for key, value in self.db.execute(select(Setting.key, Setting.value))
        }

    def save(self, key: str, value: Any, description: str) -> None:
        setting = self.db.scalar(select(Setting).where(Setting.key == key))
        if setting is None:
            setting = Setting(key=key)
            self.db.add(setting)
        setting.value = value
        setting.description = description

    def recalculate_khr_prices(self, rate: int) -> int:
        def in_khr(usd):
            hundreds = func.round(usd * rate / 100)
            return case((usd > 0, func.greatest(hundreds, 1) * 100), else_=0)

        usd = aliased(ProductPrice)
        prices = self.db.execute(
            update(ProductPrice)
            .where(
                ProductPrice.currency == "KHR",
                usd.currency == "USD",
                usd.product_id == ProductPrice.product_id,
                usd.variant_id.is_not_distinct_from(ProductPrice.variant_id),
            )
            .values(price=in_khr(usd.price))
            .execution_options(synchronize_session=False)
        )
        modifiers = self.db.execute(
            update(Modifier)
            .values(additional_price_khr=in_khr(Modifier.additional_price_usd))
            .execution_options(synchronize_session=False)
        )
        return prices.rowcount + modifiers.rowcount
