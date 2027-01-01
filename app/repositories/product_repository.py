import uuid
from collections.abc import Sequence

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session, contains_eager, selectinload

from app.models.category import Category
from app.models.product import Product
from app.models.product_price import ProductPrice
from app.models.product_variant import ProductVariant
from app.schemas.product_schemas import Price


class ProductRepository:
    def __init__(self, db: Session):
        self.db = db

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
        filters = []
        if category_id is not None:
            filters.append(Product.category_id == category_id)
        if is_active is not None:
            filters.append(Product.is_active.is_(is_active))
        if active_category_only:
            filters.append(Category.is_active)
        if query and query.strip():
            search = query.strip()
            filters.append(
                or_(
                    Product.name.icontains(search, autoescape=True),
                    Product.sku.icontains(search, autoescape=True),
                    Product.description.icontains(search, autoescape=True),
                    Category.name.icontains(search, autoescape=True),
                    Category.slug.icontains(search, autoescape=True),
                )
            )

        products = self.db.scalars(
            select(Product)
            .join(Product.category)
            .options(contains_eager(Product.category), selectinload(Product.prices))
            .where(*filters)
            .order_by(
                *([Product.created_at.desc()] if newest_first else []),
                Product.name,
                Product.id,
            )
            .offset(offset)
            .limit(limit)
        ).all()
        total = self.db.scalar(
            select(func.count())
            .select_from(Product)
            .join(Product.category)
            .where(*filters)
        )
        return products, total or 0

    def get(self, product_id: uuid.UUID) -> Product | None:
        return self.db.get(Product, product_id)

    def lock(self, product: Product) -> None:
        """Make other price or modifier group changes of this product wait for this one."""
        self.db.execute(
            select(Product.id).where(Product.id == product.id).with_for_update()
        )
        self.db.expire(product, ["prices", "modifier_group_links"])

    def replace_prices(
        self,
        current: Sequence[ProductPrice],
        prices: Sequence[Price],
        *,
        product_id: uuid.UUID,
        variant_id: uuid.UUID | None = None,
    ) -> None:
        """Turn the current price rows into the given prices. Lock the product first."""
        remaining = {row.currency: row for row in current}
        for new in prices:
            if row := remaining.pop(new.currency, None):
                row.price = new.price
            else:
                self.db.add(
                    ProductPrice(
                        product_id=product_id,
                        variant_id=variant_id,
                        currency=new.currency,
                        price=new.price,
                    )
                )
        for removed in remaining.values():
            self.db.delete(removed)

    def delete(self, product: Product) -> None:
        # Prices and modifier group links go with the product or variant.
        self.db.execute(
            delete(ProductVariant).where(ProductVariant.product_id == product.id)
        )
        self.db.execute(delete(Product).where(Product.id == product.id))

    def add(self, product: Product) -> None:
        self.db.add(product)
