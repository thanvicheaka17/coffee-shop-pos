from __future__ import annotations

import uuid

from sqlalchemy.orm import Session

from app.core.exceptions import bad_request, not_found
from app.models.product import Product
from app.models.product_price import ProductPrice
from app.models.product_variant import ProductVariant
from app.repositories.product_repository import ProductRepository
from app.repositories.variant_repository import VariantRepository
from app.schemas.product_schemas import PricesUpdate
from app.schemas.variant_schemas import VariantCreate, VariantUpdate


class VariantService:
    def __init__(self, db: Session):
        self.db = db
        self.repository = VariantRepository(self.db)
        self.products = ProductRepository(self.db)

    def list(
        self,
        product: Product,
        *,
        offset: int,
        limit: int,
        query: str | None = None,
        is_active: bool | None = None,
    ) -> tuple[list[ProductVariant], int]:
        return self.repository.list(
            product.id, offset=offset, limit=limit, query=query, is_active=is_active
        )

    def get(self, variant_id: uuid.UUID) -> ProductVariant:
        variant = self.repository.get(variant_id)
        if variant is None:
            raise not_found("Variant not found")
        return variant

    def create(self, product: Product, data: VariantCreate) -> ProductVariant:
        variant = ProductVariant(product_id=product.id, **data.model_dump())
        self.repository.add(variant)
        self.db.commit()
        return variant

    def update(self, variant_id: uuid.UUID, data: VariantUpdate) -> ProductVariant:
        variant = self.get(variant_id)
        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(variant, field, value)
        self.db.commit()
        return variant

    def deactivate(self, variant_id: uuid.UUID) -> None:
        self.get(variant_id).is_active = False
        self.db.commit()

    def replace_prices(
        self, variant_id: uuid.UUID, data: PricesUpdate
    ) -> list[ProductPrice]:
        """Replace the variant's prices. Those of the product and other variants stay."""
        variant = self.get(variant_id)
        self.products.lock(variant.product)
        self.db.expire(variant, ["prices"])
        self.products.replace_prices(
            variant.prices,
            data.prices,
            product_id=variant.product_id,
            variant_id=variant.id,
        )
        self.db.commit()
        self.db.expire(variant, ["prices"])
        return variant.prices

    def validate_selection(
        self, product: Product, variant_id: uuid.UUID
    ) -> ProductVariant:
        """Check the variant chosen for one order item. For use by order creation."""
        variant = self.repository.get(variant_id)
        if variant is None or variant.product_id != product.id or not variant.is_active:
            raise bad_request(
                "The selected variant is inactive or not available for this product"
            )
        return variant
