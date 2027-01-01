import uuid

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.role import Role


class RoleRepository:
    def __init__(self, db: Session):
        self.db = db

    def get(self, role_id: uuid.UUID) -> Role | None:
        return self.db.get(Role, role_id)

    def list(
        self, *, offset: int, limit: int, query: str | None = None
    ) -> tuple[list[Role], int]:
        stmt = select(Role)
        count_stmt = select(func.count()).select_from(Role)

        if query and query.strip():
            search = f"%{query.strip()}%"
            filters = or_(
                Role.name.ilike(search),
                Role.slug.ilike(search),
            )
            stmt = stmt.where(filters)
            count_stmt = count_stmt.where(filters)

        roles = self.db.scalars(stmt.order_by(Role.slug).offset(offset).limit(limit))
        return list(roles), self.db.scalar(select(func.count()).select_from(Role)) or 0

    def add(self, role: Role) -> None:
        self.db.add(role)

    def delete(self, role: Role) -> None:
        self.db.delete(role)
