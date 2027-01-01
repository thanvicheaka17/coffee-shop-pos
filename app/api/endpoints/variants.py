import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_permission
from app.models.user import User
from app.permissions.definitions import Permission
from app.schemas.common import ApiResponse, Page, PaginationParams
from app.schemas.product_schemas import Price, PricesUpdate
from app.schemas.variant_schemas import VariantCreate, VariantResponse, VariantUpdate
from app.services.product_service import ProductService
from app.services.variant_service import VariantService

Db = Annotated[Session, Depends(get_db)]

Viewer = Annotated[
    User,
    Depends(require_permission(Permission.VARIANTS_VIEW, Permission.PRODUCTS_VIEW)),
]
can_manage = [Depends(require_permission(Permission.VARIANTS_MANAGE))]

router = APIRouter(
    tags=["Variants"],
    dependencies=[Depends(require_permission(Permission.VARIANTS_VIEW))],
)


@router.get(
    "/products/{product_id}/variants", response_model=ApiResponse[Page[VariantResponse]]
)
def list_variants(
    product_id: uuid.UUID,
    pagination: PaginationParams,
    db: Db,
    user: Viewer,
    is_active: Annotated[
        bool | None,
        Query(description="Ignored without variants.manage: always active only"),
    ] = None,
):
    permissions = user.role.permissions
    product = ProductService(db).get(
        product_id, active_only=Permission.PRODUCTS_MANAGE not in permissions
    )
    variants, total = VariantService(db).list(
        product,
        offset=pagination.offset,
        limit=pagination.page_size,
        query=pagination.query,
        is_active=is_active if Permission.VARIANTS_MANAGE in permissions else True,
    )
    return {
        "success": True,
        "data": {
            "items": variants,
            "total": total,
            "page": pagination.page,
            "page_size": pagination.page_size,
        },
    }


@router.post(
    "/products/{product_id}/variants",
    response_model=VariantResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can_manage,
)
def create_variant(product_id: uuid.UUID, variant: VariantCreate, db: Db):
    return VariantService(db).create(ProductService(db).get(product_id), variant)


@router.put(
    "/variants/{variant_id}", response_model=VariantResponse, dependencies=can_manage
)
def update_variant(variant_id: uuid.UUID, variant: VariantUpdate, db: Db):
    return VariantService(db).update(variant_id, variant)


@router.delete(
    "/variants/{variant_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=can_manage,
)
def deactivate_variant(variant_id: uuid.UUID, db: Db) -> None:
    """Deactivate. The variant, its prices and past orders are kept."""
    VariantService(db).deactivate(variant_id)


@router.put(
    "/variants/{variant_id}/prices", response_model=list[Price], dependencies=can_manage
)
def replace_variant_prices(variant_id: uuid.UUID, prices: PricesUpdate, db: Db):
    """Replace the variant's own prices. The product's prices are not touched."""
    return VariantService(db).replace_prices(variant_id, prices)
