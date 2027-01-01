import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_permission
from app.models.user import User
from app.permissions.definitions import Permission
from app.schemas.common import Page, PaginationParams
from app.schemas.role_schemas import RoleCreate, RoleResponse, RoleUpdate
from app.services.role_service import RoleService

manage_roles = require_permission(Permission.ROLES_MANAGE)
Actor = Annotated[User, Depends(manage_roles)]
Db = Annotated[Session, Depends(get_db)]

router = APIRouter(
    prefix="/roles", tags=["Roles & Permissions"], dependencies=[Depends(manage_roles)]
)


@router.get("", response_model=Page[RoleResponse])
def list_roles(pagination: PaginationParams, db: Db):
    roles, total = RoleService(db).list(
        offset=pagination.offset, limit=pagination.page_size, query=pagination.query
    )
    return {
        "items": roles,
        "total": total,
        "page": pagination.page,
        "page_size": pagination.page_size,
    }


@router.post("", response_model=RoleResponse, status_code=status.HTTP_201_CREATED)
def create_role(data: RoleCreate, actor: Actor, db: Db):
    return RoleService(db).create(data, actor)


@router.put("/{role_id}", response_model=RoleResponse)
def update_role(role_id: uuid.UUID, data: RoleUpdate, actor: Actor, db: Db):
    return RoleService(db).update(role_id, data, actor)


@router.delete("/{role_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_role(role_id: uuid.UUID, actor: Actor, db: Db) -> None:
    RoleService(db).delete(role_id, actor)
