from __future__ import annotations

import hashlib
import uuid
from decimal import ROUND_CEILING, ROUND_FLOOR, ROUND_HALF_UP, Decimal

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import bad_request, conflict, not_found
from app.core.live import announce_order_change
from app.models.order import Order, OrderItem, OrderItemModifier, OrderStatusHistory
from app.models.product import Product
from app.models.product_variant import ProductVariant
from app.models.user import User
from app.repositories.cart_repository import CartRepository
from app.repositories.customer_repository import CustomerRepository
from app.repositories.order_repository import OrderRepository
from app.repositories.product_repository import ProductRepository
from app.schemas.order_schemas import OrderCreate, OrderFilters, OrderItemCreate
from app.services.modifier_service import ModifierService
from app.services.setting_service import SettingService
from app.services.variant_service import VariantService

WALK_IN_NAME = "Walk-in"
# Completed and cancelled orders cannot change any more.
ALLOWED_TRANSITIONS = {
    "pending": {"preparing", "cancelled"},
    "preparing": {"ready", "cancelled"},
    "ready": {"completed", "cancelled"},
}
MAX_AMOUNT = Decimal("999999999999.99")  # NUMERIC(14, 2)
KHR_ROUNDING = {
    "nearest_100": ROUND_HALF_UP,
    "up_100": ROUND_CEILING,
    "down_100": ROUND_FLOOR,
}


def round_total(amount: Decimal, currency: str, khr_rounding_rule: str) -> Decimal:
    """Round a KHR total to whole 100 riel. The rule "none" and USD change nothing."""
    if currency != "KHR" or khr_rounding_rule == "none":
        return amount
    hundreds = (amount / 100).quantize(
        Decimal(1), rounding=KHR_ROUNDING[khr_rounding_rule]
    )
    return (hundreds * 100).quantize(Decimal("0.01"))


class OrderService:
    def __init__(self, db: Session):
        self.db = db
        self.repository = OrderRepository(self.db)
        self.carts = CartRepository(self.db)
        self.customers = CustomerRepository(self.db)
        self.products = ProductRepository(self.db)
        self.settings = SettingService(self.db)
        self.variants = VariantService(self.db)
        self.modifiers = ModifierService(self.db)

    def list(
        self,
        filters: OrderFilters,
        *,
        offset: int,
        limit: int,
        query: str | None = None,
    ) -> tuple[list[Order], int]:
        return self.repository.list(filters, offset=offset, limit=limit, query=query)

    def get(self, order_id: uuid.UUID) -> Order:
        order = self.repository.get(order_id)
        if order is None:
            raise not_found("Order not found")
        return order

    def change_status(
        self, order_id: uuid.UUID, new_status: str, user: User, notes: str | None
    ) -> Order:
        order = self.repository.get_for_update(order_id)
        if order is None:
            raise not_found("Order not found")
        if new_status not in ALLOWED_TRANSITIONS.get(order.status, ()):
            raise conflict(
                f"Order status cannot change from {order.status} to {new_status}"
            )
        self.repository.add(
            OrderStatusHistory(
                order_id=order.id,
                old_status=order.status,
                new_status=new_status,
                changed_by=user.id,
                notes=notes,
            )
        )
        order.status = new_status
        announce_order_change(self.db)
        self.db.commit()
        return self.get(order_id)

    def create(
        self, data: OrderCreate, cashier: User, idempotency_key: str | None
    ) -> Order:
        cashier_id = cashier.id
        request_hash = hashlib.sha256(data.model_dump_json().encode()).hexdigest()
        # Before any check: a retry must succeed even if the catalog changed in between.
        if existing := self._find_retry(idempotency_key, request_hash, cashier_id):
            self.carts.delete(cashier_id)
            self.db.commit()
            return existing

        settings = self.settings.get()
        if data.currency not in settings.supported_currencies:
            raise bad_request(
                f"Orders in {data.currency} are turned off in the settings"
            )
        customer_id, customer_name = self._resolve_customer(data)
        items = [
            self._build_item(item, data.currency, position, settings.product_options)
            for position, item in enumerate(data.items)
        ]
        subtotal = sum((item.subtotal for item in items), Decimal(0))
        if subtotal > MAX_AMOUNT:
            raise bad_request("The order total is too large")
        if data.discount_amount > subtotal:
            raise bad_request("The discount cannot exceed the subtotal")
        total = round_total(
            subtotal - data.discount_amount, data.currency, settings.khr_rounding_rule
        )
        if total > MAX_AMOUNT:
            raise bad_request("The order total is too large")

        status = "completed" if data.completed else "pending"
        order = Order(
            order_number=f"{settings.order_prefix}-{self.repository.next_number()}",
            idempotency_key=idempotency_key,
            request_hash=request_hash if idempotency_key else None,
            customer_id=customer_id,
            customer_name=customer_name,
            cashier_id=cashier_id,
            order_type=data.order_type,
            currency=data.currency,
            subtotal=subtotal,
            discount_amount=data.discount_amount,
            total_amount=total,
            status=status,
            notes=data.notes,
            items=items,
            status_history=[
                OrderStatusHistory(new_status=status, changed_by=cashier_id)
            ],
        )
        # Together with the order: a cart must not survive it, or it could be charged twice.
        self.carts.delete(cashier_id)
        announce_order_change(self.db)
        self.repository.add(order)
        try:
            self.db.commit()
        except IntegrityError:
            self.db.rollback()
            # The same request may have been saved by a parallel retry a moment ago.
            if existing := self._find_retry(idempotency_key, request_hash, cashier_id):
                return existing
            raise
        return order

    def _find_retry(
        self, key: str | None, request_hash: str, cashier_id: uuid.UUID
    ) -> Order | None:
        order = self.repository.get_by_idempotency_key(key) if key else None
        if order and (order.request_hash, order.cashier_id) != (
            request_hash,
            cashier_id,
        ):
            raise conflict(
                "This Idempotency-Key was already used for a different order"
            )
        return order

    def _resolve_customer(self, data: OrderCreate) -> tuple[uuid.UUID | None, str]:
        if data.customer_type == "walk_in":
            return None, WALK_IN_NAME
        if data.customer_type == "named":
            return None, data.customer_name
        customer = self.customers.get(data.customer_id)
        if customer is None:
            raise bad_request("Customer does not exist")
        return customer.id, customer.name

    def _build_item(
        self, data: OrderItemCreate, currency: str, position: int, has_options: bool
    ) -> OrderItem:
        product = self.products.get(data.product_id)
        if product is None:
            raise bad_request("Product does not exist")
        if not (product.is_active and product.category.is_active):
            raise bad_request(f"Product is not available: {product.name}")

        variant = None
        if data.variant_id is not None:
            variant = self.variants.validate_selection(product, data.variant_id)
        # With options turned off nobody can choose, so a required group is not asked for.
        selected = (
            self.modifiers.validate_selection(product, data.modifier_ids)
            if has_options or data.modifier_ids
            else []
        )
        modifiers = [
            OrderItemModifier(
                modifier_id=modifier.id,
                modifier_name=modifier.name,
                additional_price=modifier.additional_price(currency),
            )
            for modifier in selected
        ]
        modifiers.sort(key=lambda modifier: modifier.modifier_name)

        unit_price = self._price(product, variant, currency) + sum(
            modifier.additional_price for modifier in modifiers
        )
        subtotal = unit_price * data.quantity
        if subtotal > MAX_AMOUNT:
            raise bad_request("The order total is too large")
        return OrderItem(
            product_id=product.id,
            variant_id=variant.id if variant else None,
            product_name=product.name,
            variant_name=variant.name if variant else None,
            unit_price=unit_price,
            quantity=data.quantity,
            subtotal=subtotal,
            notes=data.notes,
            sort_order=position,
            modifiers=modifiers,
        )

    @staticmethod
    def _price(
        product: Product, variant: ProductVariant | None, currency: str
    ) -> Decimal:
        """Only a price set for exactly this product or variant and currency counts."""
        for row in variant.prices if variant else product.base_prices:
            if row.currency == currency:
                return row.price
        name = f"{product.name} ({variant.name})" if variant else product.name
        raise bad_request(f"No {currency} price is set for {name}")
