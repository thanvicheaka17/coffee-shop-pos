from __future__ import annotations

import random
import string
import uuid

from slugify import slugify
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import bad_request, conflict, not_found
from app.models.category import Category
from app.models.product import Product
from app.models.product_price import ProductPrice
from app.repositories.category_repository import CategoryRepository
from app.repositories.product_repository import ProductRepository
from app.schemas.product_schemas import PricesUpdate, ProductCreate, ProductUpdate


class ProductService:
    def __init__(self, db: Session):
        self.db = db
        self.repository = ProductRepository(self.db)
        self.categories = CategoryRepository(self.db)

    def list(
        self,
        *,
        offset: int,
        limit: int,
        query: str | None = None,
        category_id: uuid.UUID | None = None,
        is_active: bool | None = None,
        active_category_only: bool = False,
        newest_first: bool = False,
    ) -> tuple[list[Product], int]:
        return self.repository.list(
            offset=offset,
            limit=limit,
            query=query,
            category_id=category_id,
            is_active=is_active,
            active_category_only=active_category_only,
            newest_first=newest_first,
        )

    def get(self, product_id: uuid.UUID, *, active_only: bool = False) -> Product:
        """active_only also hides products whose category is inactive."""
        product = self.repository.get(product_id)
        if product is None or (
            active_only and not (product.is_active and product.category.is_active)
        ):
            raise not_found("Product not found")
        return product

    def create(self, data: ProductCreate) -> Product:
        values = data.model_dump(exclude={"category_id"})
        values["sku"] = data.sku or self.generate_unique_sku(data.name)
        product = Product(
            category=self._get_assignable_category(data.category_id), **values
        )
        self.repository.add(product)
        self._commit()
        return product

    def update(self, product_id: uuid.UUID, data: ProductUpdate) -> Product:
        product = self.get(product_id)
        values = data.model_dump(exclude_unset=True)

        # A product may stay in a category that was deactivated after it was assigned.
        category_id = values.pop("category_id", product.category_id)
        if category_id != product.category_id:
            product.category = self._get_assignable_category(category_id)

        for field, value in values.items():
            setattr(product, field, value)
        self._commit()
        return product

    def deactivate(self, product_id: uuid.UUID) -> None:
        self.get(product_id).is_active = False
        self._commit()

    def delete(self, product_id: uuid.UUID) -> None:
        """Delete for good, with its variants and prices. The database refuses ordered products."""
        product = self.get(product_id)
        try:
            self.repository.delete(product)
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise conflict(
                "This product is in past orders, so it cannot be deleted. Make it inactive instead."
            ) from exc

    def replace_prices(
        self, product_id: uuid.UUID, data: PricesUpdate
    ) -> list[ProductPrice]:
        """Replace the base prices. Variant prices are not touched."""
        product = self.get(product_id)
        self.repository.lock(product)

        self.repository.replace_prices(
            product.base_prices, data.prices, product_id=product.id
        )
        self._commit()
        self.db.expire(product, ["prices"])
        return product.base_prices

    def generate_unique_sku(self, name: str) -> str:
        # 94 + "-" + 5 random characters fits the 100-character column.
        base_sku = slugify(name, max_length=94) or "product"

        random_sku = "".join(
            random.choices(string.ascii_lowercase + string.digits, k=5)
        )

        return f"{base_sku}-{random_sku}"

    def _get_assignable_category(self, category_id: uuid.UUID) -> Category:
        category = self.categories.get(category_id)
        if category is None:
            raise not_found("Category not found")
        if not category.is_active:
            raise bad_request("Category is inactive")
        return category

    def _commit(self) -> None:
        try:
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            if getattr(exc.orig.diag, "constraint_name", None) == "uq_products_sku":
                raise conflict("SKU already exists") from exc
            raise
