from datetime import datetime
from decimal import Decimal
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.setting_schemas import PaperSize


class ReceiptShop(BaseModel):
    """Null: not configured in the settings yet."""

    name: str | None
    address: str | None
    phone: str | None


class ReceiptModifier(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    name: Annotated[str, Field(validation_alias="modifier_name")]
    additional_price: Decimal


class ReceiptItem(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    product_name: str
    variant_name: str | None
    modifiers: list[ReceiptModifier]
    quantity: int
    unit_price: Annotated[Decimal, Field(description="Includes the modifiers")]
    subtotal: Decimal


class ReceiptOrder(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    order_number: str
    created_at: datetime
    status: Annotated[
        str, Field(description="Order status, for example to mark a cancelled order")
    ]
    customer_name: str
    order_type: str
    currency: str
    items: list[ReceiptItem]
    subtotal: Decimal
    discount_amount: Decimal
    total_amount: Decimal


class ReceiptResponse(BaseModel):
    shop: ReceiptShop
    paper_size: PaperSize
    cashier_name: str
    order: ReceiptOrder
