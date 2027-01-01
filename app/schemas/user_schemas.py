import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, EmailStr, Field, SecretStr

NewPassword = Annotated[SecretStr, Field(min_length=8, max_length=128)]


class LoginRequest(BaseModel):
    username: str
    password: str


class TokenResponse(BaseModel):
    message: str
    access_token: str
    refresh_token: str
    token_type: str = "bearer"


class MessageResponse(BaseModel):
    message: str


class CurrentUserResponse(BaseModel):
    id: uuid.UUID
    username: str
    name: str
    email: str | None
    role: str
    permissions: list[str]


class UserCreate(BaseModel):
    username: str
    name: str
    email: Annotated[EmailStr | None, Field(max_length=255)] = None
    role_id: uuid.UUID
    password: NewPassword
    is_active: bool = True


class UserUpdate(BaseModel):
    """Replaces every field, so all are required. Only the password can be left out."""

    username: str
    name: str
    email: Annotated[EmailStr | None, Field(max_length=255)]
    role_id: uuid.UUID
    is_active: bool
    password: NewPassword | None = None


class UserRoleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    name: str
    slug: str


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    username: str
    name: str
    email: str | None
    role: UserRoleResponse
    is_active: bool
    is_owner: Annotated[
        bool, Field(description="The default admin. Only they can edit it")
    ]
    created_at: datetime
    updated_at: datetime
