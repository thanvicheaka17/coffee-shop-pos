import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_permission
from app.models.user import User
from app.permissions.definitions import Permission
from app.schemas.common import ApiResponse, Page, PaginationParams
from app.schemas.user_schemas import UserCreate, UserResponse, UserUpdate
from app.services.user_service import UserService

manage_users = require_permission(Permission.USERS_MANAGE)
Actor = Annotated[User, Depends(manage_users)]
Db = Annotated[Session, Depends(get_db)]

router = APIRouter(
    prefix="/users", tags=["Users"], dependencies=[Depends(manage_users)]
)


@router.get("", response_model=ApiResponse[Page[UserResponse]])
def list_users(pagination: PaginationParams, db: Db):
    users, total = UserService(db).list(
        offset=pagination.offset, limit=pagination.page_size, query=pagination.query
    )
    return {
        "success": True,
        "data": {
            "items": users,
            "total": total,
            "page": pagination.page,
            "page_size": pagination.page_size,
        },
    }


@router.post("", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
def create_user(data: UserCreate, actor: Actor, db: Db):
    return UserService(db).create(data, actor)


@router.get("/{user_id}", response_model=UserResponse)
def get_user(user_id: uuid.UUID, db: Db):
    return UserService(db).get(user_id)


@router.put("/{user_id}", response_model=UserResponse)
def update_user(user_id: uuid.UUID, data: UserUpdate, actor: Actor, db: Db):
    return UserService(db).update(user_id, data, actor)


@router.delete("/{user_id}", status_code=status.HTTP_204_NO_CONTENT)
def deactivate_user(user_id: uuid.UUID, actor: Actor, db: Db) -> None:
    """Deactivate the user. The account is kept, because orders refer to it."""
    UserService(db).deactivate(user_id, actor)
