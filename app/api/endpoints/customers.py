import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_permission
from app.permissions.definitions import Permission
from app.schemas.common import ApiResponse, Page, PaginationParams
from app.schemas.customer_schemas import (
    CustomerCreate,
    CustomerResponse,
    CustomerUpdate,
)
from app.schemas.order_schemas import OrderSummary
from app.services.customer_service import CustomerService

Db = Annotated[Session, Depends(get_db)]

# Everyone here needs customers.view. Changing customers also needs customers.manage.
can_manage = [Depends(require_permission(Permission.CUSTOMERS_MANAGE))]
can_view_orders = [Depends(require_permission(Permission.ORDERS_VIEW))]

router = APIRouter(
    prefix="/customers",
    tags=["Customers"],
    dependencies=[Depends(require_permission(Permission.CUSTOMERS_VIEW))],
)


@router.get("", response_model=ApiResponse[Page[CustomerResponse]])
def list_customers(pagination: PaginationParams, db: Db):
    customers, total = CustomerService(db).list(
        offset=pagination.offset,
        limit=pagination.page_size,
        query=pagination.query,
    )
    return {
        "success": True,
        "data": {
            "items": customers,
            "total": total,
            "page": pagination.page,
            "page_size": pagination.page_size,
        },
    }


@router.post(
    "",
    response_model=CustomerResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=can_manage,
)
def create_customer(customer: CustomerCreate, db: Db):
    return CustomerService(db).create(customer)


@router.get("/{customer_id}", response_model=CustomerResponse)
def get_customer(customer_id: uuid.UUID, db: Db):
    return CustomerService(db).get(customer_id)


@router.get(
    "/{customer_id}/orders",
    response_model=Page[OrderSummary],
    dependencies=can_view_orders,
)
def list_customer_orders(
    customer_id: uuid.UUID,
    db: Db,
    page: Annotated[int, Query(ge=1, le=1_000_000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
):
    orders, total = CustomerService(db).list_orders(
        customer_id, offset=(page - 1) * page_size, limit=page_size
    )
    return {"items": orders, "total": total, "page": page, "page_size": page_size}


@router.put("/{customer_id}", response_model=CustomerResponse, dependencies=can_manage)
def update_customer(customer_id: uuid.UUID, customer: CustomerUpdate, db: Db):
    return CustomerService(db).update(customer_id, customer)


@router.delete(
    "/{customer_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=can_manage
)
def delete_customer(customer_id: uuid.UUID, db: Db) -> None:
    """Delete permanently. Past orders keep the customer's name."""
    CustomerService(db).delete(customer_id)
