import uuid
from typing import Annotated

from pydantic import BaseModel, ConfigDict, EmailStr, Field

from app.schemas.common import Text

CustomerName = Annotated[Text, Field(max_length=150, examples=["Dara"])]
CustomerEmail = Annotated[
    EmailStr | None, Field(max_length=255, examples=["dara@example.com"])
]
CustomerPhone = Annotated[
    str | None,
    Field(
        pattern=r"^\+?[0-9][0-9 -]{5,28}$",
        description="Local or international number, such as 012345678 or +85512345678",
        examples=["012345678"],
    ),
]
CustomerNotes = Annotated[Text | None, Field(examples=["Less sugar"])]


class CustomerResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    email: str | None
    phone: str | None
    notes: str | None


class CustomerCreate(BaseModel):
    name: CustomerName
    email: CustomerEmail = None
    phone: CustomerPhone = None
    notes: CustomerNotes = None


class CustomerUpdate(BaseModel):
    """Optional fields that are left out keep their value. Send null to clear one."""

    name: CustomerName
    email: CustomerEmail = None
    phone: CustomerPhone = None
    notes: CustomerNotes = None
