import uuid
from datetime import UTC, datetime, timedelta
from typing import NamedTuple

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import (
    create_access_token,
    create_refresh_token,
    unauthorized,
    verify_token,
)
from app.models.refresh_token import RefreshToken
from app.repositories.refresh_token import RefreshTokenRepository
from app.services.user_service import UserService


class TokenPair(NamedTuple):
    access_token: str
    refresh_token: str


class AuthService:
    def __init__(self, db: Session):
        self.db = db
        self.sessions = RefreshTokenRepository(db)

    def login(self, username: str, password: str) -> TokenPair:
        user = UserService(self.db).authenticate(username, password)
        if user is None:
            raise unauthorized("Invalid credentials")

        self.sessions.delete_expired(user.id)
        session = RefreshToken(id=uuid.uuid4(), user_id=user.id)
        self.sessions.add(session)
        return self._issue_tokens(session)

    def refresh(self, refresh_token: str) -> TokenPair:
        """Swap a refresh token for a new pair. The old refresh token stops working."""
        payload = verify_token(refresh_token, "refresh")
        session = self.sessions.get_for_update(uuid.UUID(payload["sid"]))
        if session is None or session.revoked_at is not None:
            raise unauthorized("Invalid token")
        if session.jti != uuid.UUID(payload["jti"]):
            # An already used token came back, so it may be stolen: end the session.
            self._revoke(session)
            raise unauthorized("Invalid token")
        if not session.user.is_active:
            self._revoke(session)
            raise unauthorized("User not found or inactive")
        return self._issue_tokens(session)

    def logout(self, session: RefreshToken) -> None:
        """End the session. Its access and refresh tokens stop working at once."""
        self._revoke(session)

    def _issue_tokens(self, session: RefreshToken) -> TokenPair:
        session.jti = uuid.uuid4()
        session.expires_at = datetime.now(UTC) + timedelta(
            days=get_settings().refresh_token_expire_days
        )
        self.db.commit()
        return TokenPair(
            access_token=create_access_token(session.user_id, session.id),
            refresh_token=create_refresh_token(
                session.user_id, session.id, session.jti, session.expires_at
            ),
        )

    def _revoke(self, session: RefreshToken) -> None:
        session.revoked_at = datetime.now(UTC)
        self.db.commit()
