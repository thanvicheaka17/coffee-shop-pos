from __future__ import annotations

import uuid
from typing import Any

from sqlalchemy.orm import Session

from app.core.exceptions import bad_request, not_found, unprocessable
from app.models.modifier import Modifier, ModifierGroup, ProductModifierGroup
from app.models.product import Product
from app.repositories.modifier_repository import ModifierRepository
from app.repositories.product_repository import ProductRepository
from app.schemas.modifier_schemas import (
    ModifierCreate,
    ModifierGroupCreate,
    ModifierGroupUpdate,
    ModifierUpdate,
    check_selection_rules,
)


class ModifierService:
    def __init__(self, db: Session):
        self.db = db
        self.repository = ModifierRepository(self.db)
        self.products = ProductRepository(self.db)

    # Groups

    def list_groups(
        self,
        *,
        offset: int,
        limit: int,
        query: str | None = None,
        is_active: bool | None = None,
    ) -> tuple[list[ModifierGroup], int]:
        return self.repository.list_groups(
            offset=offset, limit=limit, query=query, is_active=is_active
        )

    def get_group(
        self, group_id: uuid.UUID, *, active_only: bool = False
    ) -> ModifierGroup:
        group = self.repository.get_group(group_id)
        if group is None or (active_only and not group.is_active):
            raise not_found("Modifier group not found")
        return group

    def create_group(self, data: ModifierGroupCreate) -> ModifierGroup:
        group = ModifierGroup(**data.model_dump())
        self.repository.add(group)
        self.db.commit()
        return group

    def update_group(
        self, group_id: uuid.UUID, data: ModifierGroupUpdate
    ) -> ModifierGroup:
        group = self.get_group(group_id)
        changes = data.model_dump(exclude_unset=True)
        # The rules cover several fields, so check the result of the change, not only its input.
        rule_fields = (
            "selection_type",
            "min_selection",
            "max_selection",
            "is_required",
        )
        try:
            check_selection_rules(
                **{
                    field: changes.get(field, getattr(group, field))
                    for field in rule_fields
                }
            )
        except ValueError as exc:
            raise unprocessable(str(exc)) from exc
        for field, value in changes.items():
            setattr(group, field, value)
        self.db.commit()
        return group

    def deactivate_group(self, group_id: uuid.UUID) -> None:
        self.get_group(group_id).is_active = False
        self.db.commit()

    # Modifiers

    def list_modifiers(
        self,
        group_id: uuid.UUID,
        *,
        offset: int,
        limit: int,
        query: str | None = None,
        is_active: bool | None = None,
    ) -> tuple[list[Modifier], int]:
        return self.repository.list_modifiers(
            group_id, offset=offset, limit=limit, query=query, is_active=is_active
        )

    def get_modifier(self, modifier_id: uuid.UUID) -> Modifier:
        modifier = self.repository.get_modifier(modifier_id)
        if modifier is None:
            raise not_found("Modifier not found")
        return modifier

    def create_modifier(self, group_id: uuid.UUID, data: ModifierCreate) -> Modifier:
        group = self.get_group(group_id)
        modifier = Modifier(modifier_group_id=group.id, **data.model_dump())
        self.repository.add(modifier)
        self.db.commit()
        return modifier

    def update_modifier(self, modifier_id: uuid.UUID, data: ModifierUpdate) -> Modifier:
        modifier = self.get_modifier(modifier_id)
        for field, value in data.model_dump(exclude_unset=True).items():
            setattr(modifier, field, value)
        self.db.commit()
        return modifier

    def deactivate_modifier(self, modifier_id: uuid.UUID) -> None:
        self.get_modifier(modifier_id).is_active = False
        self.db.commit()

    # Products

    def product_options(
        self, product: Product, *, active_only: bool
    ) -> list[dict[str, Any]]:
        fields = (
            "id",
            "name",
            "selection_type",
            "min_selection",
            "max_selection",
            "is_required",
            "is_active",
        )
        return [
            {field: getattr(group, field) for field in fields}
            | {
                "modifiers": sorted(
                    (m for m in group.modifiers if m.is_active or not active_only),
                    key=lambda m: (m.name, m.id),
                )
            }
            for group in self.repository.product_groups(product.id)
            if group.is_active or not active_only
        ]

    def assign_groups(
        self, product: Product, group_ids: list[uuid.UUID]
    ) -> list[dict[str, Any]]:
        self.products.lock(product)
        current = {
            link.modifier_group_id: link for link in product.modifier_group_links
        }
        links = []
        for position, group_id in enumerate(group_ids):
            link = current.get(group_id)
            if link is None:
                group = self.get_group(group_id)
                # A group that was deactivated after it was assigned may stay.
                if not group.is_active:
                    raise bad_request(f"Modifier group is inactive: {group.name}")
                link = ProductModifierGroup(modifier_group_id=group.id)
            link.sort_order = position
            links.append(link)
        product.modifier_group_links = links
        self.db.commit()
        return self.product_options(product, active_only=False)

    def validate_selection(
        self, product: Product, modifier_ids: list[uuid.UUID]
    ) -> list[Modifier]:
        """Check the modifiers chosen for one order item and return them in display order.

        Order creation takes the names and Modifier.additional_price(currency) from these.
        """
        remaining = set(modifier_ids)
        if len(remaining) != len(modifier_ids):
            raise bad_request("A modifier can only be selected once")

        selected = []
        for group in self.repository.product_groups(product.id):
            if not group.is_active:
                continue
            chosen = [m for m in group.modifiers if m.is_active and m.id in remaining]
            remaining -= {m.id for m in chosen}
            self._check_count(group, len(chosen))
            selected += sorted(chosen, key=lambda m: (m.name, m.id))
        if remaining:
            raise bad_request(
                "A selected modifier is inactive or not available for this product"
            )
        return selected

    @staticmethod
    def _check_count(group: ModifierGroup, count: int) -> None:
        if count == 0 and not group.is_required:
            return
        if count < group.min_selection:
            raise bad_request(f"{group.name}: select at least {group.min_selection}")
        maximum = 1 if group.selection_type == "single" else group.max_selection
        if maximum is not None and count > maximum:
            raise bad_request(f"{group.name}: select at most {maximum}")
