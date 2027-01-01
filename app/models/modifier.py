from __future__ import annotations

import uuid
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    ForeignKey,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin

if TYPE_CHECKING:
    from app.models.product import Product


class ModifierGroup(TimestampMixin, Base):
    __tablename__ = "modifier_groups"
    __table_args__ = (
        CheckConstraint(
            "selection_type IN ('single', 'multiple')", name="selection_type_valid"
        ),
        CheckConstraint("min_selection >= 0", name="min_selection_non_negative"),
        CheckConstraint(
            "max_selection IS NULL OR (max_selection >= 1 AND max_selection >= min_selection)",
            name="max_selection_valid",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    selection_type: Mapped[str] = mapped_column(String(20), nullable=False)
    min_selection: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )
    max_selection: Mapped[int | None] = mapped_column(Integer)
    is_required: Mapped[bool] = mapped_column(
        Boolean, default=False, server_default="false", nullable=False
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default="true", nullable=False
    )

    modifiers: Mapped[list[Modifier]] = relationship(
        back_populates="group", passive_deletes="all"
    )
    product_links: Mapped[list[ProductModifierGroup]] = relationship(
        back_populates="group", passive_deletes="all"
    )


class Modifier(TimestampMixin, Base):
    __tablename__ = "modifiers"
    __table_args__ = (
        CheckConstraint(
            "additional_price_usd >= 0", name="additional_price_usd_non_negative"
        ),
        CheckConstraint(
            "additional_price_khr >= 0", name="additional_price_khr_non_negative"
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    modifier_group_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("modifier_groups.id", ondelete="RESTRICT"),
        index=True,
        nullable=False,
    )
    name: Mapped[str] = mapped_column(String(150), nullable=False)
    # No default: a modifier's price must be set explicitly in both currencies.
    additional_price_usd: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False
    )
    additional_price_khr: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), nullable=False
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default="true", nullable=False
    )

    group: Mapped[ModifierGroup] = relationship(back_populates="modifiers")

    def additional_price(self, currency: str) -> Decimal:
        return {"USD": self.additional_price_usd, "KHR": self.additional_price_khr}[
            currency
        ]


class ProductModifierGroup(Base):
    __tablename__ = "product_modifier_groups"
    __table_args__ = (UniqueConstraint("product_id", "modifier_group_id"),)

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("products.id", ondelete="CASCADE"), nullable=False
    )
    modifier_group_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("modifier_groups.id", ondelete="CASCADE"), index=True, nullable=False
    )
    sort_order: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )

    product: Mapped[Product] = relationship(back_populates="modifier_group_links")
    group: Mapped[ModifierGroup] = relationship(back_populates="product_links")
