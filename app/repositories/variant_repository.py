import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session, selectinload

from app.models.product_variant import ProductVariant


class VariantRepository:
    def __init__(self, db: Session):
        self.db = db

    def list(
        self,
        product_id: uuid.UUID,
        *,
        offset: int,
        limit: int,
        query: str | None = None,
        is_active: bool | None = None,
    ) -> tuple[list[ProductVariant], int]:
        filters = [ProductVariant.product_id == product_id]
        if is_active is not None:
            filters.append(ProductVariant.is_active.is_(is_active))
        if query and query.strip():
            filters.append(
                ProductVariant.name.icontains(query.strip(), autoescape=True)
            )

        variants = self.db.scalars(
            select(ProductVariant)
            .where(*filters)
            .options(selectinload(ProductVariant.prices))
            .order_by(ProductVariant.created_at, ProductVariant.name, ProductVariant.id)
            .offset(offset)
            .limit(limit)
        ).all()
        total = self.db.scalar(
            select(func.count()).select_from(ProductVariant).where(*filters)
        )
        return variants, total or 0

    def get(self, variant_id: uuid.UUID) -> ProductVariant | None:
        return self.db.get(ProductVariant, variant_id)

    def add(self, variant: ProductVariant) -> None:
        self.db.add(variant)
