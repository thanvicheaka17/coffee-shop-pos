from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

from app.schemas.common import Text

ModifierName = Annotated[Text, Field(max_length=150)]
SelectionType = Literal["single", "multiple"]
MinSelection = Annotated[int, Field(ge=0, le=2_147_483_647)]
MaxSelection = Annotated[
    int | None, Field(ge=1, le=2_147_483_647, description="null: no limit")
]
AdditionalPrice = Annotated[Decimal, Field(ge=0, max_digits=14, decimal_places=2)]


def check_selection_rules(
    selection_type: str,
    min_selection: int,
    max_selection: int | None,
    is_required: bool,
) -> None:
    if max_selection is not None and min_selection > max_selection:
        raise ValueError("min_selection cannot exceed max_selection")

    if is_required and min_selection < 1:
        raise ValueError("Required groups must have min_selection >= 1")

    if selection_type == "single":
        if max_selection not in (None, 1):
            raise ValueError("Single selection allows at most one option")

        if min_selection > 1:
            raise ValueError("Single selection cannot require more than one option")


class ModifierGroupCreate(BaseModel):
    """In an optional group, min_selection only applies once something is selected."""

    name: ModifierName
    selection_type: SelectionType
    min_selection: MinSelection = 0
    max_selection: MaxSelection = None
    is_required: bool = False
    is_active: bool = True

    @model_validator(mode="after")
    def validate_selection(self):
        check_selection_rules(
            self.selection_type,
            self.min_selection,
            self.max_selection,
            self.is_required,
        )
        return self


class ModifierGroupUpdate(BaseModel):
    """Fields that are left out keep their value. Only max_selection can be null."""

    name: ModifierName = None
    selection_type: SelectionType = None
    min_selection: MinSelection = None
    max_selection: MaxSelection = None
    is_required: bool = None
    is_active: bool = None


class ModifierGroupResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    name: str
    selection_type: str
    min_selection: int
    max_selection: int | None
    is_required: bool
    is_active: bool


class ModifierCreate(BaseModel):
    name: ModifierName
    additional_price_usd: AdditionalPrice
    additional_price_khr: AdditionalPrice
    is_active: bool = True


class ModifierUpdate(BaseModel):
    """Fields that are left out keep their value."""

    name: ModifierName = None
    additional_price_usd: AdditionalPrice = None
    additional_price_khr: AdditionalPrice = None
    is_active: bool = None


class ModifierResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    modifier_group_id: UUID
    name: str
    additional_price_usd: Decimal
    additional_price_khr: Decimal
    is_active: bool


class ProductModifierGroupResponse(ModifierGroupResponse):
    modifiers: list[ModifierResponse]


def _no_duplicates(ids: list[UUID]) -> list[UUID]:
    if len(set(ids)) != len(ids):
        raise ValueError("Each group can only be assigned once")
    return ids


class AssignModifierGroups(BaseModel):
    """The complete list of groups, in display order."""

    group_ids: Annotated[list[UUID], AfterValidator(_no_duplicates)]
