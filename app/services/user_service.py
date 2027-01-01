import uuid

from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.exceptions import bad_request, conflict, forbidden, not_found
from app.core.security import DUMMY_PASSWORD_HASH, hash_password, verify_password
from app.models.role import Role
from app.models.user import User
from app.permissions.definitions import ADMIN_ROLE_SLUG
from app.repositories.refresh_token import RefreshTokenRepository
from app.repositories.role_repository import RoleRepository
from app.repositories.user_repository import UserRepository
from app.schemas.user_schemas import UserCreate, UserUpdate
from app.services.access import ensure_can_grant


class UserService:
    def __init__(self, db: Session):
        self.db = db
        self.repository = UserRepository(db)
        self.roles = RoleRepository(db)
        self.sessions = RefreshTokenRepository(db)

    def authenticate(self, username: str, password: str) -> User | None:
        """Return the user if the password is correct and the account is active."""
        user = self.repository.get_user_by_username(username)
        password_hash = user.password_hash if user else DUMMY_PASSWORD_HASH
        password_ok = verify_password(password, password_hash)
        if user is None or not password_ok or not user.is_active:
            return None
        return user

    def list(self, *, offset: int, limit: int, query: str) -> tuple[list[User], int]:
        return self.repository.list(offset=offset, limit=limit, query=query)

    def create(self, data: UserCreate, actor: User) -> User:
        user = User(
            role=self._get_assignable_role(data.role_id, actor),
            username=data.username,
            name=data.name,
            email=data.email,
            password_hash=hash_password(data.password.get_secret_value()),
            is_active=data.is_active,
        )
        self.repository.add(user)
        self._commit()
        return user

    def update(self, user_id: uuid.UUID, data: UserUpdate, actor: User) -> User:
        user = self.get(user_id)
        if user.is_owner:
            if user.id != actor.id:
                raise forbidden("Only the default admin can edit this account")
            if data.role_id != user.role_id or not data.is_active:
                raise conflict("The default admin always stays an active administrator")
        ensure_can_grant(actor, user.role.permissions)
        role = self._get_assignable_role(data.role_id, actor)
        if not data.is_active or role.slug != ADMIN_ROLE_SLUG:
            self._ensure_not_last_admin(user)

        # A new password or a deactivation signs the user out everywhere.
        if data.password is not None or not data.is_active:
            self.sessions.revoke_all(user.id)
        if data.password is not None:
            user.password_hash = hash_password(data.password.get_secret_value())
        user.role = role
        user.username = data.username
        user.name = data.name
        user.email = data.email
        user.is_active = data.is_active
        self._commit()
        return user

    def get(self, user_id: uuid.UUID) -> User:
        user = self.repository.get(user_id)
        if user is None:
            raise not_found("User not found")
        return user

    def deactivate(self, user_id: uuid.UUID, actor: User) -> None:
        user = self.get(user_id)
        if user.is_owner:
            raise conflict("The default admin cannot be deactivated")
        ensure_can_grant(actor, user.role.permissions)
        self._ensure_not_last_admin(user)
        self.sessions.revoke_all(user.id)
        user.is_active = False
        self._commit()

    def _get_assignable_role(self, role_id: uuid.UUID, actor: User) -> Role:
        role = self.roles.get(role_id)
        if role is None:
            raise bad_request("Role does not exist")
        ensure_can_grant(actor, role.permissions)
        return role

    def _ensure_not_last_admin(self, user: User) -> None:
        is_active_admin = user.is_active and user.role.slug == ADMIN_ROLE_SLUG
        if is_active_admin and not self.repository.other_active_admin_exists(user.id):
            raise conflict(
                "The last active administrator cannot be deactivated or change role"
            )

    def _commit(self) -> None:
        try:
            self.db.commit()
        except IntegrityError as exc:
            self.db.rollback()
            if getattr(exc.orig.diag, "constraint_name", None) == "uq_users_username":
                raise conflict("Username already exists") from exc
            raise
