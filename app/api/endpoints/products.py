import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_permission
from app.models.user import User
from app.permissions.definitions import Permission
from app.schemas.common import ApiResponse, Page, PaginationParams
from app.schemas.modifier_schemas import (
    AssignModifierGroups,
    ProductModifierGroupResponse,
)
from app.schemas.product_schemas import (
    Price,
    PricesUpdate,
    ProductCreate,
    ProductResponse,
    ProductUpdate,
)
from app.services.modifier_service import ModifierService
from app.services.product_service import ProductService

Db = Annotated[Session, Depends(get_db)]

# Everyone here needs products.view. Changing products, or seeing inactive ones,
# also needs products.manage.
Viewer = Annotated[User, Depends(require_permission(Permission.PRODUCTS_VIEW))]
can_manage = [Depends(require_permission(Permission.PRODUCTS_MANAGE))]

router = APIRouter(
    prefix="/products",
    tags=["Products"],
    dependencies=[Depends(require_permission(Permission.PRODUCTS_VIEW))],
)


def _sees_inactive(user: User) -> bool:
    return Permission.PRODUCTS_MANAGE in user.role.permissions


@router.get("", response_model=ApiResponse[Page[ProductResponse]])
def list_products(
    pagination: PaginationParams,
    db: Db,
    user: Viewer,
    category_id: uuid.UUID | None = None,
    is_active: Annotated[
        bool | None,
        Query(description="Ignored without products.manage: always active only"),
    ] = None,
    sort: Annotated[
        Literal["name", "newest"], Query(description="newest: last created first")
    ] = "name",
):
    sees_inactive = _sees_inactive(user)
    products, total = ProductService(db).list(
        offset=pagination.offset,
        limit=pagination.page_size,
        query=pagination.query,
        category_id=category_id,
        is_active=is_active if sees_inactive else True,
        active_category_only=not sees_inactive,
        newest_first=sort == "newest",
    )
    return {
        "success": True,
        "data": {
            "items": products,
            "total": total,
            "page": pagination.page,
            "page_size": pagination.page_size,
        },
    }


@router.get("/{product_id}", response_model=ProductResponse)
def get_product(product_id: uuid.UUID, db: Db, user: Viewer):
    return ProductService(db).get(product_id, active_only=not _sees_inactive(user))


@router.post(
    "",
    response_model=ProductResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can_manage,
)
def create_product(product: ProductCreate, db: Db):
    return ProductService(db).create(product)


@router.put("/{product_id}", response_model=ProductResponse, dependencies=can_manage)
def update_product(product_id: uuid.UUID, product: ProductUpdate, db: Db):
    return ProductService(db).update(product_id, product)


@router.delete(
    "/{product_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=can_manage
)
def delete_product(
    product_id: uuid.UUID,
    db: Db,
    permanent: Annotated[
        bool, Query(description="true: delete for good. Refused once it was ordered.")
    ] = False,
) -> None:
    """Deactivate, or delete for good with permanent=true. The product and past orders are kept when deactivated."""
    if permanent:
        ProductService(db).delete(product_id)
    else:
        ProductService(db).deactivate(product_id)


@router.get("/{product_id}/prices", response_model=list[Price])
def get_product_prices(product_id: uuid.UUID, db: Db, user: Viewer):
    return (
        ProductService(db)
        .get(product_id, active_only=not _sees_inactive(user))
        .base_prices
    )


@router.put("/{product_id}/prices", response_model=list[Price], dependencies=can_manage)
def replace_product_prices(product_id: uuid.UUID, prices: PricesUpdate, db: Db):
    """Replace the product's own prices. Prices of its variants are not touched."""
    return ProductService(db).replace_prices(product_id, prices)


@router.get(
    "/{product_id}/modifiers",
    response_model=list[ProductModifierGroupResponse],
    dependencies=[Depends(require_permission(Permission.MODIFIERS_VIEW))],
)
def get_product_modifiers(
    product_id: uuid.UUID,
    db: Db,
    user: Viewer,
    is_active: Annotated[
        bool,
        Query(description="true: hide inactive groups and modifiers from managers too"),
    ] = False,
):
    """The product's modifier groups and their options, in display order."""
    product = ProductService(db).get(product_id, active_only=not _sees_inactive(user))
    sees_inactive_modifiers = Permission.MODIFIERS_MANAGE in user.role.permissions
    return ModifierService(db).product_options(
        product, active_only=is_active or not sees_inactive_modifiers
    )


@router.put(
    "/{product_id}/modifier-groups",
    response_model=list[ProductModifierGroupResponse],
    dependencies=[
        Depends(
            require_permission(Permission.PRODUCTS_MANAGE, Permission.MODIFIERS_MANAGE)
        )
    ],
)
def assign_product_modifier_groups(
    product_id: uuid.UUID, data: AssignModifierGroups, db: Db
):
    """Replace the product's modifier groups. Their order in the list is the display order."""
    product = ProductService(db).get(product_id)
    return ModifierService(db).assign_groups(product, data.group_ids)
