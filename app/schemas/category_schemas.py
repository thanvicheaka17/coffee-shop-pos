import uuid
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import Text

CategoryName = Annotated[Text, Field(max_length=150, examples=["Hot drinks"])]
CategorySlug = Annotated[
    str,
    Field(max_length=150, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$", examples=["hot-drinks"]),
]
SortOrder = Annotated[int, Field(ge=0, le=2_147_483_647, description="Lowest first")]


class CategoryResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str
    description: str | None
    sort_order: int
    is_active: bool


class CategoryCreate(BaseModel):
    name: CategoryName
    slug: Annotated[
        CategorySlug | None, Field(description="Generated from the name when left out")
    ] = None
    description: Text | None = None
    sort_order: SortOrder = 0
    is_active: bool = True


class CategoryUpdate(BaseModel):
    """Fields that are left out keep their value. Only the description can be null."""

    name: CategoryName = None
    slug: CategorySlug = None
    description: Text | None = None
    sort_order: SortOrder = None
    is_active: bool = None
