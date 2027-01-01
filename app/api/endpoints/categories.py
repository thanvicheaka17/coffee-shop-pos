import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_permission
from app.models.user import User
from app.permissions.definitions import Permission
from app.schemas.category_schemas import (
    CategoryCreate,
    CategoryResponse,
    CategoryUpdate,
)
from app.schemas.common import ApiResponse, Page, PaginationParams
from app.services.category_service import CategoryService

Db = Annotated[Session, Depends(get_db)]

# Everyone here needs categories.view. Changing categories, or seeing inactive ones,
# also needs categories.manage.
Viewer = Annotated[User, Depends(require_permission(Permission.CATEGORIES_VIEW))]
can_manage = [Depends(require_permission(Permission.CATEGORIES_MANAGE))]

router = APIRouter(
    prefix="/categories",
    tags=["Categories"],
    dependencies=[Depends(require_permission(Permission.CATEGORIES_VIEW))],
)


def _sees_inactive(user: User) -> bool:
    return Permission.CATEGORIES_MANAGE in user.role.permissions


@router.get("", response_model=ApiResponse[Page[CategoryResponse]])
def list_categories(
    pagination: PaginationParams,
    db: Db,
    user: Viewer,
    is_active: Annotated[
        bool | None,
        Query(description="Ignored without categories.manage: always active only"),
    ] = None,
):
    categories, total = CategoryService(db).list(
        offset=pagination.offset,
        limit=pagination.page_size,
        query=pagination.query,
        is_active=is_active if _sees_inactive(user) else True,
    )
    return {
        "success": True,
        "data": {
            "items": categories,
            "total": total,
            "page": pagination.page,
            "page_size": pagination.page_size,
        },
    }


@router.get("/{category_id}", response_model=CategoryResponse)
def get_category(category_id: uuid.UUID, db: Db, user: Viewer):
    return CategoryService(db).get(category_id, active_only=not _sees_inactive(user))


@router.post(
    "",
    response_model=CategoryResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can_manage,
)
def create_category(category: CategoryCreate, db: Db):
    return CategoryService(db).create(category)


@router.put("/{category_id}", response_model=CategoryResponse, dependencies=can_manage)
def update_category(category_id: uuid.UUID, category: CategoryUpdate, db: Db):
    return CategoryService(db).update(category_id, category)


@router.delete(
    "/{category_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=can_manage
)
def delete_category(
    category_id: uuid.UUID,
    db: Db,
    permanent: Annotated[
        bool, Query(description="true: delete for good. Refused while it has products.")
    ] = False,
) -> None:
    """Deactivate, or delete for good with permanent=true. The category, its products and past orders are kept when deactivated."""
    if permanent:
        CategoryService(db).delete(category_id)
    else:
        CategoryService(db).deactivate(category_id)
