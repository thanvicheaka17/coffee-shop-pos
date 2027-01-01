from typing import Annotated

from fastapi import APIRouter, Depends, status
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_permission
from app.models.user import User
from app.permissions.definitions import Permission
from app.repositories.cart_repository import CartRepository
from app.schemas.cart_schemas import CartResponse, CartSave

Db = Annotated[Session, Depends(get_db)]
Cashier = Annotated[User, Depends(require_permission(Permission.ORDERS_CREATE))]

router = APIRouter(prefix="/cart", tags=["Cart"])


@router.get("", response_model=CartResponse)
def get_cart(db: Db, user: Cashier):
    """Your own unfinished order, or null."""
    return {"data": CartRepository(db).get(user.id)}


@router.put("", status_code=status.HTTP_204_NO_CONTENT)
def save_cart(cart: CartSave, db: Db, user: Cashier) -> None:
    """Replace your cart. Creating an order deletes it."""
    CartRepository(db).save(user.id, cart.data)
    db.commit()


@router.delete("", status_code=status.HTTP_204_NO_CONTENT)
def delete_cart(db: Db, user: Cashier) -> None:
    CartRepository(db).delete(user.id)
    db.commit()
