import uuid

from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, joinedload

from app.models.role import Role
from app.models.user import User
from app.permissions.definitions import ADMIN_ROLE_SLUG


class UserRepository:
    def __init__(self, db: Session):
        self.db = db

    def get(self, user_id: uuid.UUID) -> User | None:
        return self.db.get(User, user_id)

    def get_user_by_username(self, username: str) -> User | None:
        return self.db.scalar(select(User).where(User.username == username))

    def list(
        self,
        *,
        offset: int,
        limit: int,
        query: str | None = None,
    ) -> tuple[list[User], int]:

        stmt = select(User).options(joinedload(User.role))
        count_stmt = select(func.count()).select_from(User)

        if query and query.strip():
            search = f"%{query.strip()}%"

            filters = or_(
                User.name.ilike(search),
                User.username.ilike(search),
                User.email.ilike(search),
            )

            stmt = stmt.where(filters)
            count_stmt = count_stmt.where(filters)

        users = (
            self.db.scalars(
                stmt.order_by(User.username, User.id).offset(offset).limit(limit)
            )
            .unique()
            .all()
        )

        total = self.db.scalar(count_stmt) or 0

        return users, total

    def add(self, user: User) -> None:
        self.db.add(user)

    def other_active_admin_exists(self, user_id: uuid.UUID) -> bool:
        """Locks the admin role, so two admins can't remove each other at the same time."""
        admin_role_id = self.db.scalar(
            select(Role.id).where(Role.slug == ADMIN_ROLE_SLUG).with_for_update()
        )
        other_admin = self.db.scalar(
            select(User.id)
            .where(User.role_id == admin_role_id, User.is_active, User.id != user_id)
            .limit(1)
        )
        return other_admin is not None
