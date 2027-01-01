import random
import string
import uuid

from slugify import slugify
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import conflict, not_found
from app.models.category import Category
from app.repositories.category_repository import CategoryRepository
from app.schemas.category_schemas import CategoryCreate, CategoryUpdate


class CategoryService:
    def __init__(self, db: Session):
        self.db = db
        self.repository = CategoryRepository(db)

    def get(self, category_id: uuid.UUID, *, active_only: bool = False) -> Category:
        category = self.repository.get(category_id)
        if category is None or (active_only and not category.is_active):
            raise not_found("Category not found")
        return category

    def list(
        self,
        *,
        offset: int,
        limit: int,
        query: str | None = None,
        is_active: bool | None = None,
    ) -> tuple[list[Category], int]:
        return self.repository.list(
            offset=offset, limit=limit, query=query, is_active=is_active
        )

    def create(self, data: CategoryCreate) -> Category:
        values = data.model_dump()
        values["slug"] = data.slug or self.generate_unique_slug(data.name)
        category = Category(**values)
        self.repository.add(category)
        self._commit()
        return category

    def update(self, category_id: uuid.UUID, data: CategoryUpdate) -> Category:
        category = self.get(category_id)
        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(category, field, value)
        self._commit()
        return category

    def deactivate(self, category_id: uuid.UUID) -> None:
        self.get(category_id).is_active = False
        self._commit()

    def delete(self, category_id: uuid.UUID) -> None:
        """Delete for good. The database refuses a category that has products."""
        category = self.get(category_id)
        try:
            self.repository.delete(category)
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise conflict(
                "This category still has products. Move or delete them first."
            ) from exc

    def generate_unique_slug(self, name: str) -> str:
        # 144 + "-" + 5 random characters fits the 150-character column.
        base_slug = slugify(name, max_length=144) or "category"

        random_suffix = "".join(
            random.choices(string.ascii_lowercase + string.digits, k=5)
        )

        return f"{base_slug}-{random_suffix}"

    def _commit(self) -> None:
        try:
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            if getattr(exc.orig.diag, "constraint_name", None) == "uq_categories_slug":
                raise conflict("Category slug already exists") from exc
            raise
