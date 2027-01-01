import uuid

from sqlalchemy import delete, func, select, update
from sqlalchemy.orm import Session

from app.models.refresh_token import RefreshToken


class RefreshTokenRepository:
    def __init__(self, db: Session):
        self.db = db

    def add(self, session: RefreshToken) -> None:
        self.db.add(session)

    def get_for_update(self, session_id: uuid.UUID) -> RefreshToken | None:
        """Lock the row, so simultaneous refresh and logout calls run one at a time."""
        return self.db.scalar(
            select(RefreshToken).where(RefreshToken.id == session_id).with_for_update()
        )

    def delete_expired(self, user_id: uuid.UUID) -> None:
        self.db.execute(
            delete(RefreshToken).where(
                RefreshToken.user_id == user_id, RefreshToken.expires_at < func.now()
            )
        )

    def revoke_all(self, user_id: uuid.UUID) -> None:
        self.db.execute(
            update(RefreshToken)
            .where(RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None))
            .values(revoked_at=func.now())
        )
