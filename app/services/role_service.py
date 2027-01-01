import uuid

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import conflict, not_found
from app.models.role import Role
from app.models.user import User
from app.permissions.definitions import ADMIN_ROLE_SLUG
from app.repositories.role_repository import RoleRepository
from app.schemas.role_schemas import RoleCreate, RoleUpdate
from app.services.access import ensure_can_grant


class RoleService:
    def __init__(self, db: Session):
        self.db = db
        self.repository = RoleRepository(db)

    def list(
        self, *, offset: int, limit: int, query: str | None = None
    ) -> tuple[list[Role], int]:
        return self.repository.list(offset=offset, limit=limit, query=query)

    def create(self, data: RoleCreate, actor: User) -> Role:
        ensure_can_grant(actor, data.permissions)
        role = Role(
            name=data.name,
            slug=data.slug,
            permissions=[p.value for p in data.permissions],
            is_system=False,
        )
        self.repository.add(role)
        try:
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise conflict("Role slug already exists") from exc
        return role

    def update(self, role_id: uuid.UUID, data: RoleUpdate, actor: User) -> Role:
        role = self.repository.get(role_id)
        if role is None:
            raise not_found("Role not found")
        if role.slug == ADMIN_ROLE_SLUG:
            raise conflict("The admin role cannot be changed")
        ensure_can_grant(actor, [*role.permissions, *data.permissions])

        role.name = data.name
        role.permissions = [p.value for p in data.permissions]
        self.db.commit()
        return role

    def delete(self, role_id: uuid.UUID, actor: User) -> None:
        role = self.repository.get(role_id)
        if role is None:
            raise not_found("Role not found")
        if role.is_system:
            raise conflict("System roles cannot be deleted")
        ensure_can_grant(actor, role.permissions)
        self.repository.delete(role)
        try:
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            raise conflict("Role is still assigned to users") from exc
