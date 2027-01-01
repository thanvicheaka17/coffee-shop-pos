import uuid
from datetime import datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field

from app.schemas.category_schemas import CategoryResponse
from app.schemas.common import Text

ProductName = Annotated[Text, Field(max_length=200, examples=["Iced latte"])]
ProductSku = Annotated[Text, Field(max_length=100, examples=["LAT-ICE"])]


class Price(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    currency: Literal["USD", "KHR"]
    price: Annotated[
        Decimal, Field(ge=0, max_digits=14, decimal_places=2, examples=["2.50"])
    ]


def _one_price_per_currency(prices: list[Price]) -> list[Price]:
    if len({price.currency for price in prices}) != len(prices):
        raise ValueError("Each currency can only have one price")
    return prices


class PricesUpdate(BaseModel):
    """The complete list of prices. A currency that is left out loses its price."""

    prices: Annotated[list[Price], AfterValidator(_one_price_per_currency)]


class ProductResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    sku: str | None
    name: str
    description: str | None
    image_url: str | None
    is_active: bool
    created_at: datetime
    category: CategoryResponse
    prices: Annotated[list[Price], Field(validation_alias="base_prices")]


class ProductCreate(BaseModel):
    category_id: uuid.UUID
    name: ProductName
    sku: Annotated[
        ProductSku | None, Field(description="Generated from the name when left out")
    ] = None
    description: Text | None = None
    image_url: Text | None = None
    is_active: bool = True


class ProductUpdate(BaseModel):
    """Fields that are left out keep their value. SKU, description and image can be null."""

    category_id: uuid.UUID = None
    name: ProductName = None
    sku: ProductSku | None = None
    description: Text | None = None
    image_url: Text | None = None
    is_active: bool = None
