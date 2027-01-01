import uuid
from datetime import datetime
from typing import Annotated

from pydantic import AfterValidator, BaseModel, ConfigDict

from app.permissions.definitions import Permission

# Unknown permission names are rejected with a 422. Duplicates are dropped.
PermissionList = Annotated[
    list[Permission], AfterValidator(lambda v: list(dict.fromkeys(v)))
]


class RoleUpdate(BaseModel):
    name: str
    permissions: PermissionList


class RoleCreate(RoleUpdate):
    slug: str


class RoleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str
    permissions: list[str]
    is_system: bool
    created_at: datetime
    updated_at: datetime
