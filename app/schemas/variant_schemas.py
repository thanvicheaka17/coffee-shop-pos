import uuid
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import Text
from app.schemas.product_schemas import Price

VariantName = Annotated[Text, Field(max_length=100, examples=["Large"])]


class VariantResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    product_id: uuid.UUID
    name: str
    is_active: bool
    prices: list[Price]


class VariantCreate(BaseModel):
    name: VariantName
    is_active: bool = True


class VariantUpdate(BaseModel):
    """Fields that are left out keep their value."""

    name: VariantName = None
    is_active: bool = None
