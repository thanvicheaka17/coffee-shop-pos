import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_permission
from app.models.user import User
from app.permissions.definitions import Permission
from app.schemas.common import ApiResponse, Page, PaginationParams
from app.schemas.modifier_schemas import (
    ModifierCreate,
    ModifierGroupCreate,
    ModifierGroupResponse,
    ModifierGroupUpdate,
    ModifierResponse,
    ModifierUpdate,
)
from app.services.modifier_service import ModifierService

Db = Annotated[Session, Depends(get_db)]

Viewer = Annotated[User, Depends(require_permission(Permission.MODIFIERS_VIEW))]
can_manage = [Depends(require_permission(Permission.MODIFIERS_MANAGE))]
IsActive = Annotated[
    bool | None,
    Query(description="Ignored without modifiers.manage: always active only"),
]

router = APIRouter(
    tags=["Modifiers"],
    dependencies=[Depends(require_permission(Permission.MODIFIERS_VIEW))],
)


def _sees_inactive(user: User) -> bool:
    return Permission.MODIFIERS_MANAGE in user.role.permissions


@router.get("/modifier-groups", response_model=ApiResponse[Page[ModifierGroupResponse]])
def list_modifier_groups(
    pagination: PaginationParams, db: Db, user: Viewer, is_active: IsActive = None
):
    groups, total = ModifierService(db).list_groups(
        offset=pagination.offset,
        limit=pagination.page_size,
        query=pagination.query,
        is_active=is_active if _sees_inactive(user) else True,
    )
    return {
        "success": True,
        "data": {
            "items": groups,
            "total": total,
            "page": pagination.page,
            "page_size": pagination.page_size,
        },
    }


@router.post(
    "/modifier-groups",
    response_model=ModifierGroupResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can_manage,
)
def create_modifier_group(group: ModifierGroupCreate, db: Db):
    return ModifierService(db).create_group(group)


@router.put(
    "/modifier-groups/{group_id}",
    response_model=ModifierGroupResponse,
    dependencies=can_manage,
)
def update_modifier_group(group_id: uuid.UUID, group: ModifierGroupUpdate, db: Db):
    return ModifierService(db).update_group(group_id, group)


@router.delete(
    "/modifier-groups/{group_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=can_manage,
)
def deactivate_modifier_group(group_id: uuid.UUID, db: Db) -> None:
    """Deactivate. The group, its modifiers and past orders are kept."""
    ModifierService(db).deactivate_group(group_id)


@router.get(
    "/modifier-groups/{group_id}/modifiers",
    response_model=ApiResponse[Page[ModifierResponse]],
)
def list_modifiers(
    group_id: uuid.UUID,
    pagination: PaginationParams,
    db: Db,
    user: Viewer,
    is_active: IsActive = None,
):
    service = ModifierService(db)
    sees_inactive = _sees_inactive(user)
    group = service.get_group(group_id, active_only=not sees_inactive)
    modifiers, total = service.list_modifiers(
        group.id,
        offset=pagination.offset,
        limit=pagination.page_size,
        query=pagination.query,
        is_active=is_active if sees_inactive else True,
    )
    return {
        "success": True,
        "data": {
            "items": modifiers,
            "total": total,
            "page": pagination.page,
            "page_size": pagination.page_size,
        },
    }


@router.post(
    "/modifier-groups/{group_id}/modifiers",
    response_model=ModifierResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can_manage,
)
def create_modifier(group_id: uuid.UUID, modifier: ModifierCreate, db: Db):
    return ModifierService(db).create_modifier(group_id, modifier)


@router.put(
    "/modifiers/{modifier_id}", response_model=ModifierResponse, dependencies=can_manage
)
def update_modifier(modifier_id: uuid.UUID, modifier: ModifierUpdate, db: Db):
    return ModifierService(db).update_modifier(modifier_id, modifier)


@router.delete(
    "/modifiers/{modifier_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=can_manage,
)
def deactivate_modifier(modifier_id: uuid.UUID, db: Db) -> None:
    """Deactivate. The modifier and past orders are kept."""
    ModifierService(db).deactivate_modifier(modifier_id)
