import uuid

from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.models.category import Category


class CategoryRepository:
    def __init__(self, db: Session):
        self.db = db

    def get(self, category_id: uuid.UUID) -> Category | None:
        return self.db.get(Category, category_id)

    def list(
        self,
        *,
        offset: int,
        limit: int,
        query: str | None = None,
        is_active: bool | None = None,
    ) -> tuple[list[Category], int]:
        filters = []
        if is_active is not None:
            filters.append(Category.is_active.is_(is_active))
        if query and query.strip():
            search = query.strip()
            filters.append(
                or_(
                    Category.name.icontains(search, autoescape=True),
                    Category.slug.icontains(search, autoescape=True),
                )
            )

        categories = self.db.scalars(
            select(Category)
            .where(*filters)
            .order_by(Category.sort_order, Category.name, Category.id)
            .offset(offset)
            .limit(limit)
        ).all()
        total = self.db.scalar(
            select(func.count()).select_from(Category).where(*filters)
        )
        return categories, total or 0

    def delete(self, category: Category) -> None:
        self.db.execute(delete(Category).where(Category.id == category.id))

    def add(self, category: Category) -> None:
        self.db.add(category)
