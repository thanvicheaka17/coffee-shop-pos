import uuid
from typing import Annotated

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.database import get_db
from app.core.dependencies import require_permission
from app.permissions.definitions import Permission
from app.schemas.receipt_schemas import ReceiptResponse
from app.services.receipt_service import ReceiptService

Db = Annotated[Session, Depends(get_db)]

router = APIRouter(
    tags=["Receipts"],
    dependencies=[Depends(require_permission(Permission.RECEIPTS_VIEW))],
)


@router.get("/orders/{order_id}/receipt", response_model=ReceiptResponse)
def get_receipt(order_id: uuid.UUID, db: Db):
    """Everything needed to print a receipt. Printing and layout are up to the frontend."""
    return ReceiptService(db).get(order_id)
