from __future__ import annotations

import uuid
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Numeric,
    String,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin

if TYPE_CHECKING:
    from app.models.product import Product
    from app.models.product_variant import ProductVariant


class ProductPrice(TimestampMixin, Base):
    """One price in one currency.

    variant_id NULL: base price of the product. variant_id set: price of that variant.
    """

    __tablename__ = "product_prices"
    __table_args__ = (
        ForeignKeyConstraint(
            ["product_id", "variant_id"],
            ["product_variants.product_id", "product_variants.id"],
            ondelete="CASCADE",
        ),
        CheckConstraint("currency IN ('USD', 'KHR')", name="currency_valid"),
        CheckConstraint("price >= 0", name="price_non_negative"),
        # Two partial indexes, because NULL variant_ids never conflict in a plain unique one.
        Index(
            "uq_product_prices_base_currency",
            "product_id",
            "currency",
            unique=True,
            postgresql_where=text("variant_id IS NULL"),
        ),
        Index(
            "uq_product_prices_variant_currency",
            "variant_id",
            "currency",
            unique=True,
            postgresql_where=text("variant_id IS NOT NULL"),
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), index=True, nullable=False
    )
    variant_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    price: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)

    product: Mapped[Product] = relationship(
        back_populates="prices", foreign_keys=[product_id]
    )
    variant: Mapped[ProductVariant | None] = relationship(
        back_populates="prices", overlaps="prices,product"
    )
