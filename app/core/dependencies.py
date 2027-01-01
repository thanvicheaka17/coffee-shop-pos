import uuid
from collections.abc import Callable
from typing import Annotated

from fastapi import Depends
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session, joinedload

from app.core.database import get_db
from app.core.exceptions import forbidden
from app.core.security import unauthorized, verify_token
from app.models.refresh_token import RefreshToken
from app.models.user import User
from app.permissions.definitions import Permission

# auto_error=False: this FastAPI version answers 403 for a missing token, we want 401.
security = HTTPBearer(auto_error=False, scheme_name="AccessToken")


def get_current_session(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(security)],
    db: Annotated[Session, Depends(get_db)],
) -> RefreshToken:
    """Return the login session of the access token. Fails once that session is logged out."""
    if credentials is None:
        raise unauthorized("Not authenticated")

    payload = verify_token(credentials.credentials, "access")
    session = db.get(
        RefreshToken,
        uuid.UUID(payload["sid"]),
        # Every request needs all three, so they are read in one query.
        options=[joinedload(RefreshToken.user).joinedload(User.role)],
    )
    if session is None or session.revoked_at is not None:
        raise unauthorized("Session has ended")
    if not session.user.is_active:
        raise unauthorized("User not found or inactive")
    return session


def get_current_user(
    session: Annotated[RefreshToken, Depends(get_current_session)],
) -> User:
    return session.user


def get_refresh_token(
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(security)],
) -> str:
    if credentials is None:
        raise unauthorized("Not authenticated")
    return credentials.credentials


def require_permission(*required: Permission) -> Callable[[User], User]:
    """Allow only users whose role has every given permission. Others get a 403.

    Permissions are read from the database on each request, so role changes apply at once.

        @router.post("/products")
        def create_product(
            user: Annotated[User, Depends(require_permission(Permission.PRODUCTS_MANAGE))],
        ): ...

    To protect a whole router: APIRouter(dependencies=[Depends(require_permission(...))])
    """
    if not required:
        raise ValueError("require_permission needs at least one permission")

    def check(user: Annotated[User, Depends(get_current_user)]) -> User:
        if not set(required) <= set(user.role.permissions):
            raise forbidden()
        return user

    return check
