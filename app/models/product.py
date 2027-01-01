from __future__ import annotations

import uuid
from typing import TYPE_CHECKING

from sqlalchemy import Boolean, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin

if TYPE_CHECKING:
    from app.models.category import Category
    from app.models.modifier import ProductModifierGroup
    from app.models.product_price import ProductPrice
    from app.models.product_variant import ProductVariant


class Product(TimestampMixin, Base):
    __tablename__ = "products"

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    category_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("categories.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    # PostgreSQL allows many NULLs in a unique column: optional, unique when supplied.
    sku: Mapped[str | None] = mapped_column(String(100), unique=True)
    name: Mapped[str] = mapped_column(String(200), index=True, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    image_url: Mapped[str | None] = mapped_column(Text)
    is_active: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default="true", nullable=False
    )

    category: Mapped[Category] = relationship(back_populates="products")
    variants: Mapped[list[ProductVariant]] = relationship(
        back_populates="product", passive_deletes="all"
    )
    # Every price row of the product, including those of its variants.
    prices: Mapped[list[ProductPrice]] = relationship(
        back_populates="product", passive_deletes="all"
    )
    modifier_group_links: Mapped[list[ProductModifierGroup]] = relationship(
        back_populates="product",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="ProductModifierGroup.sort_order",
    )

    @property
    def base_prices(self) -> list[ProductPrice]:
        """The product's own prices, without those of its variants. USD first."""
        base = [price for price in self.prices if price.variant_id is None]
        return sorted(base, key=lambda price: price.currency, reverse=True)
