from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy import ForeignKey
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UpdatedAtMixin


class SavedCart(UpdatedAtMixin, Base):
    """The order a user is still putting together in the POS. Checking out deletes it.

    The POS decides what is in `data`. Nothing is ever charged from it: an order is checked and
    priced from the catalog when it is created.
    """

    __tablename__ = "saved_carts"

    user_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    data: Mapped[dict[str, Any]] = mapped_column(JSONB, nullable=False)
