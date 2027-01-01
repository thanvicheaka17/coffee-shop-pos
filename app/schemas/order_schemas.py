import uuid
from dataclasses import dataclass
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from fastapi import Query
from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    model_validator,
)

from app.schemas.common import Text
from app.schemas.setting_schemas import Currency

OrderType = Literal["dine_in", "takeaway"]
OrderStatus = Literal["pending", "preparing", "ready", "completed", "cancelled"]


@dataclass
class OrderFilters:
    """Query parameters of the order list. Everything that is given must match."""

    status: OrderStatus | None = None
    order_type: OrderType | None = None
    currency: Currency | None = None
    cashier_id: uuid.UUID | None = None
    customer_id: uuid.UUID | None = None
    date_from: Annotated[
        AwareDatetime | None,
        Query(
            description="Created at or after, with time zone: 2026-01-31T00:00:00+07:00"
        ),
    ] = None
    date_to: Annotated[
        AwareDatetime | None,
        Query(description="Created before this time, with time zone"),
    ] = None


class OrderSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    order_number: str
    customer_name: str
    order_type: str
    currency: str
    subtotal: Decimal
    discount_amount: Decimal
    total_amount: Decimal
    status: str
    created_at: datetime


class OrderUserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str


class OrderItemModifierResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    modifier_id: uuid.UUID | None
    modifier_name: str
    additional_price: Decimal


class OrderItemResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    product_id: uuid.UUID
    variant_id: uuid.UUID | None
    product_name: str
    variant_name: str | None
    image_url: Annotated[str | None, Field(description="The product's current photo")]
    unit_price: Annotated[Decimal, Field(description="Includes the selected modifiers")]
    quantity: int
    subtotal: Decimal
    notes: str | None
    modifiers: list[OrderItemModifierResponse]


class OrderListItem(OrderSummary):
    customer_id: uuid.UUID | None
    cashier: OrderUserResponse


class OrderResponse(OrderListItem):
    notes: str | None
    items: list[OrderItemResponse]


class OrderStatusChangeResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    old_status: str | None
    new_status: str
    changed_by: Annotated[OrderUserResponse, Field(validation_alias="changed_by_user")]
    notes: str | None
    created_at: datetime


class OrderDetailResponse(OrderResponse):
    status_history: list[OrderStatusChangeResponse]


class OrderStatusUpdate(BaseModel):
    """To cancel an order, use the cancel endpoint: it needs a reason."""

    status: Literal["preparing", "ready", "completed"]
    notes: Text | None = None


class OrderCancel(BaseModel):
    reason: Text


class OrderItemCreate(BaseModel):
    # Unknown fields are rejected, so a client cannot believe that a price it sent was used.
    model_config = ConfigDict(extra="forbid")

    product_id: uuid.UUID
    variant_id: uuid.UUID | None = None
    quantity: Annotated[int, Field(ge=1, le=10_000)]
    modifier_ids: Annotated[list[uuid.UUID], Field(max_length=100)] = []
    notes: Text | None = None


class OrderCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    customer_type: Literal["walk_in", "named", "existing"] = "walk_in"
    customer_id: uuid.UUID | None = None
    customer_name: Annotated[Text, Field(max_length=150)] | None = None
    order_type: OrderType
    currency: Currency
    items: Annotated[list[OrderItemCreate], Field(min_length=1, max_length=100)]
    discount_amount: Annotated[
        Decimal,
        Field(ge=0, max_digits=14, decimal_places=2),
        # Two decimals like the database, so a retry gets exactly the same response.
        AfterValidator(lambda amount: amount.quantize(Decimal("0.01"))),
    ] = Decimal("0.00")
    notes: Text | None = None
    completed: Annotated[
        bool,
        Field(
            description="true: the sale is finished at the counter, so skip the other steps"
        ),
    ] = False

    @model_validator(mode="after")
    def validate_customer(self):
        if (self.customer_type == "existing") != (self.customer_id is not None):
            raise ValueError(
                "customer_id is required for an existing customer, and only then"
            )
        if (self.customer_type == "named") != (self.customer_name is not None):
            raise ValueError(
                "customer_name is required for a named customer, and only then"
            )
        return self
