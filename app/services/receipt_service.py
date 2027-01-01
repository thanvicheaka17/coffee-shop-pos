import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.services.order_service import OrderService
from app.services.setting_service import SettingService


class ReceiptService:
    def __init__(self, db: Session):
        self.orders = OrderService(db)
        self.settings = SettingService(db)

    def get(self, order_id: uuid.UUID) -> dict[str, Any]:
        """The receipt of a saved order. Names and prices are the order's own snapshots."""
        order = self.orders.get(order_id)
        settings = self.settings.get()
        return {
            "shop": {
                "name": settings.shop_name,
                "address": settings.shop_address,
                "phone": settings.shop_phone,
            },
            "paper_size": settings.receipt_paper_size,
            "cashier_name": order.cashier.name,
            "order": order,
        }
