import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Header, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_permission
from app.models.user import User
from app.permissions.definitions import Permission
from app.schemas.common import ApiResponse, Page, PaginationParams
from app.schemas.order_schemas import (
    OrderCancel,
    OrderCreate,
    OrderDetailResponse,
    OrderFilters,
    OrderListItem,
    OrderResponse,
    OrderStatusUpdate,
)
from app.services.order_service import OrderService

Db = Annotated[Session, Depends(get_db)]
IdempotencyKey = Annotated[
    str | None,
    Header(
        min_length=1,
        max_length=255,
        pattern=r"^[!-~]+$",
        description="Unique per order. Repeat it on a retry to get the first order back.",
    ),
]

can_view = [Depends(require_permission(Permission.ORDERS_VIEW))]

router = APIRouter(prefix="/orders", tags=["Orders"])


@router.get("", response_model=ApiResponse[Page[OrderListItem]], dependencies=can_view)
def list_orders(
    pagination: PaginationParams, filters: Annotated[OrderFilters, Depends()], db: Db
):
    """Newest first. `query` searches the order number and customer name."""
    orders, total = OrderService(db).list(
        filters,
        offset=pagination.offset,
        limit=pagination.page_size,
        query=pagination.query,
    )
    return {
        "success": True,
        "data": {
            "items": orders,
            "total": total,
            "page": pagination.page,
            "page_size": pagination.page_size,
        },
    }


@router.get("/{order_id}", response_model=OrderDetailResponse, dependencies=can_view)
def get_order(order_id: uuid.UUID, db: Db):
    return OrderService(db).get(order_id)


@router.post("", response_model=OrderResponse, status_code=status.HTTP_201_CREATED)
def create_order(
    order: OrderCreate,
    db: Db,
    cashier: Annotated[User, Depends(require_permission(Permission.ORDERS_CREATE))],
    idempotency_key: IdempotencyKey = None,
):
    """Create an order. All prices and totals are calculated from the stored prices."""
    return OrderService(db).create(order, cashier, idempotency_key)


@router.patch("/{order_id}/status", response_model=OrderDetailResponse)
def update_order_status(
    order_id: uuid.UUID,
    data: OrderStatusUpdate,
    db: Db,
    user: Annotated[User, Depends(require_permission(Permission.ORDERS_UPDATE_STATUS))],
):
    """Move the order one step: pending, preparing, ready, completed."""
    return OrderService(db).change_status(order_id, data.status, user, data.notes)


@router.post("/{order_id}/cancel", response_model=OrderDetailResponse)
def cancel_order(
    order_id: uuid.UUID,
    data: OrderCancel,
    db: Db,
    user: Annotated[User, Depends(require_permission(Permission.ORDERS_CANCEL))],
):
    """Cancel an order that is not completed. The order is kept, with the reason."""
    return OrderService(db).change_status(order_id, "cancelled", user, data.reason)
