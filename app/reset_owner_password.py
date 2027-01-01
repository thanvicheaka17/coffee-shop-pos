"""Set a new password for the default admin: python -m app.reset_owner_password

Nobody can do this in the app, so it is the way back in when the password is forgotten.
"""

from getpass import getpass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.core.security import hash_password
from app.models import User
from app.repositories.refresh_token import RefreshTokenRepository

MIN_LENGTH = 8


def reset_owner_password(session: Session, password: str) -> str:
    """Also signs the default admin out everywhere. Returns their username."""
    if len(password) < MIN_LENGTH:
        raise SystemExit(f"The password needs at least {MIN_LENGTH} characters.")
    owner = session.scalar(select(User).where(User.is_owner))
    if owner is None:
        raise SystemExit("There is no default admin. Run: python -m app.seeders")
    owner.password_hash = hash_password(password)
    RefreshTokenRepository(session).revoke_all(owner.id)
    return owner.username


def main() -> None:
    password = getpass("New password: ")
    if getpass("Repeat it: ") != password:
        raise SystemExit("The passwords are not the same.")
    with SessionLocal.begin() as session:
        username = reset_owner_password(session, password)
    print(f"Password changed for {username}.")


if __name__ == "__main__":
    main()
