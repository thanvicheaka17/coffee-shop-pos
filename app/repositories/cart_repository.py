import uuid
from typing import Any

from sqlalchemy import delete, func, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.models.saved_cart import SavedCart


class CartRepository:
    def __init__(self, db: Session):
        self.db = db

    def get(self, user_id: uuid.UUID) -> dict[str, Any] | None:
        return self.db.scalar(
            select(SavedCart.data).where(SavedCart.user_id == user_id)
        )

    def save(self, user_id: uuid.UUID, data: dict[str, Any]) -> None:
        # One statement, so that two saves at the same moment cannot both try to add the row.
        self.db.execute(
            insert(SavedCart)
            .values(user_id=user_id, data=data)
            .on_conflict_do_update(
                index_elements=[SavedCart.user_id],
                set_={"data": data, "updated_at": func.now()},
            )
        )

    def delete(self, user_id: uuid.UUID) -> None:
        self.db.execute(delete(SavedCart).where(SavedCart.user_id == user_id))
