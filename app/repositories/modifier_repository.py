from __future__ import annotations

import uuid

from sqlalchemy import func, select
from sqlalchemy.orm import Session, joinedload, selectinload

from app.models.modifier import Modifier, ModifierGroup, ProductModifierGroup


class ModifierRepository:
    def __init__(self, db: Session):
        self.db = db

    def list_groups(
        self,
        *,
        offset: int,
        limit: int,
        query: str | None = None,
        is_active: bool | None = None,
    ) -> tuple[list[ModifierGroup], int]:
        return self._list(ModifierGroup, [], offset, limit, query, is_active)

    def list_modifiers(
        self,
        group_id: uuid.UUID,
        *,
        offset: int,
        limit: int,
        query: str | None = None,
        is_active: bool | None = None,
    ) -> tuple[list[Modifier], int]:
        in_group = [Modifier.modifier_group_id == group_id]
        return self._list(Modifier, in_group, offset, limit, query, is_active)

    def _list(self, model, filters, offset, limit, query, is_active):
        if is_active is not None:
            filters.append(model.is_active.is_(is_active))
        if query and query.strip():
            filters.append(model.name.icontains(query.strip(), autoescape=True))
        items = self.db.scalars(
            select(model)
            .where(*filters)
            .order_by(model.name, model.id)
            .offset(offset)
            .limit(limit)
        ).all()
        total = self.db.scalar(select(func.count()).select_from(model).where(*filters))
        return items, total or 0

    def get_group(self, group_id: uuid.UUID) -> ModifierGroup | None:
        return self.db.get(ModifierGroup, group_id)

    def get_modifier(self, modifier_id: uuid.UUID) -> Modifier | None:
        return self.db.get(Modifier, modifier_id)

    def product_groups(self, product_id: uuid.UUID) -> list[ModifierGroup]:
        """The product's groups in display order, with their modifiers loaded."""
        links = self.db.scalars(
            select(ProductModifierGroup)
            .where(ProductModifierGroup.product_id == product_id)
            .options(
                joinedload(ProductModifierGroup.group).options(
                    selectinload(ModifierGroup.modifiers)
                )
            )
            .order_by(ProductModifierGroup.sort_order, ProductModifierGroup.id)
            .execution_options(populate_existing=True)
        ).all()
        return [link.group for link in links]

    def add(self, item: ModifierGroup | Modifier) -> None:
        self.db.add(item)
