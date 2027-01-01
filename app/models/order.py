from __future__ import annotations

import uuid
from decimal import Decimal
from typing import TYPE_CHECKING

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    Integer,
    Numeric,
    Sequence,
    String,
    Text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, CreatedAtMixin, TimestampMixin

if TYPE_CHECKING:
    from app.models.customer import Customer
    from app.models.modifier import Modifier
    from app.models.product import Product
    from app.models.product_variant import ProductVariant
    from app.models.user import User

ORDER_STATUSES_SQL = "('pending', 'preparing', 'ready', 'completed', 'cancelled')"


# The last order number: a Unix time, or one higher when two orders share a second.
order_number_seq = Sequence("order_number_seq", metadata=Base.metadata)


class Order(TimestampMixin, Base):
    __tablename__ = "orders"
    __table_args__ = (
        CheckConstraint(
            "order_type IN ('dine_in', 'takeaway')", name="order_type_valid"
        ),
        CheckConstraint("currency IN ('USD', 'KHR')", name="currency_valid"),
        CheckConstraint(f"status IN {ORDER_STATUSES_SQL}", name="status_valid"),
        CheckConstraint("subtotal >= 0", name="subtotal_non_negative"),
        CheckConstraint(
            "discount_amount >= 0 AND discount_amount <= subtotal",
            name="discount_amount_valid",
        ),
        CheckConstraint("total_amount >= 0", name="total_amount_non_negative"),
        Index(None, "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    order_number: Mapped[str] = mapped_column(String(50), unique=True, nullable=False)
    # Not in the section 3.11 table: supports the Idempotency-Key rule of Task 11.
    idempotency_key: Mapped[str | None] = mapped_column(String(255), unique=True)
    # SHA-256 of the request, to notice a key that is reused for a different order.
    request_hash: Mapped[str | None] = mapped_column(String(64))
    customer_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("customers.id", ondelete="SET NULL"), index=True
    )
    customer_name: Mapped[str] = mapped_column(String(150), nullable=False)
    cashier_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    order_type: Mapped[str] = mapped_column(String(20), nullable=False)
    currency: Mapped[str] = mapped_column(String(3), nullable=False)
    subtotal: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    discount_amount: Mapped[Decimal] = mapped_column(
        Numeric(14, 2), default=Decimal(0), server_default="0", nullable=False
    )
    total_amount: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    status: Mapped[str] = mapped_column(
        String(30),
        default="pending",
        server_default="pending",
        index=True,
        nullable=False,
    )
    notes: Mapped[str | None] = mapped_column(Text)

    customer: Mapped[Customer | None] = relationship()
    cashier: Mapped[User] = relationship()
    # Orders are never hard-deleted, so their children use RESTRICT.
    items: Mapped[list[OrderItem]] = relationship(
        back_populates="order", passive_deletes="all", order_by="OrderItem.sort_order"
    )
    status_history: Mapped[list[OrderStatusHistory]] = relationship(
        back_populates="order",
        passive_deletes="all",
        order_by="OrderStatusHistory.created_at",
    )


class OrderItem(CreatedAtMixin, Base):
    __tablename__ = "order_items"
    __table_args__ = (
        ForeignKeyConstraint(
            ["product_id", "variant_id"],
            ["product_variants.product_id", "product_variants.id"],
            ondelete="RESTRICT",
        ),
        CheckConstraint("quantity > 0", name="quantity_positive"),
        CheckConstraint("unit_price >= 0", name="unit_price_non_negative"),
        CheckConstraint("subtotal >= 0", name="subtotal_non_negative"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    order_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("orders.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("products.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    variant_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), index=True)
    product_name: Mapped[str] = mapped_column(String(200), nullable=False)
    variant_name: Mapped[str | None] = mapped_column(String(100))
    # Product or variant price plus the selected modifiers' prices.
    unit_price: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    # Position in the order, so receipts list items as they were entered.
    sort_order: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0", nullable=False
    )
    subtotal: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text)

    order: Mapped[Order] = relationship(back_populates="items")
    product: Mapped[Product] = relationship(foreign_keys=[product_id])
    # Read-only: set variant_id directly (it shares product_id with `product`).
    variant: Mapped[ProductVariant | None] = relationship(viewonly=True)
    modifiers: Mapped[list[OrderItemModifier]] = relationship(
        back_populates="order_item",
        passive_deletes="all",
        order_by="OrderItemModifier.modifier_name, OrderItemModifier.id",
    )

    @property
    def image_url(self) -> str | None:
        """The product's photo of today. Unlike the name, it is not kept with the order."""
        return self.product.image_url


class OrderItemModifier(Base):
    __tablename__ = "order_item_modifiers"
    __table_args__ = (
        CheckConstraint("additional_price >= 0", name="additional_price_non_negative"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    order_item_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("order_items.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    modifier_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("modifiers.id", ondelete="SET NULL"), index=True
    )
    modifier_name: Mapped[str] = mapped_column(String(150), nullable=False)
    additional_price: Mapped[Decimal] = mapped_column(Numeric(14, 2), nullable=False)

    order_item: Mapped[OrderItem] = relationship(back_populates="modifiers")
    modifier: Mapped[Modifier | None] = relationship()


class OrderStatusHistory(CreatedAtMixin, Base):
    __tablename__ = "order_status_history"
    __table_args__ = (
        CheckConstraint(f"old_status IN {ORDER_STATUSES_SQL}", name="old_status_valid"),
        CheckConstraint(f"new_status IN {ORDER_STATUSES_SQL}", name="new_status_valid"),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), primary_key=True, default=uuid.uuid4
    )
    order_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("orders.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    old_status: Mapped[str | None] = mapped_column(String(30))
    new_status: Mapped[str] = mapped_column(String(30), nullable=False)
    changed_by: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="RESTRICT"), index=True, nullable=False
    )
    notes: Mapped[str | None] = mapped_column(Text)

    order: Mapped[Order] = relationship(back_populates="status_history")
    changed_by_user: Mapped[User] = relationship()
