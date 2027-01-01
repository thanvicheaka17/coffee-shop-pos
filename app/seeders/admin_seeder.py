from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_password
from app.models import Role, User
from app.permissions.definitions import ADMIN_ROLE_SLUG


def seed_admin(session: Session) -> None:
    """Create the default admin, whose account only they can edit.

    An existing account is never changed. Run after seed_roles.
    """
    settings = get_settings()
    email = settings.default_admin_email
    password = settings.default_admin_password
    if not email or not password or not password.get_secret_value():
        print("Admin skipped: set DEFAULT_ADMIN_EMAIL and DEFAULT_ADMIN_PASSWORD.")
        return

    if session.scalar(select(User.id).where(User.is_owner)) is not None:
        print("Admin skipped: there is a default admin already.")
        return

    existing = session.scalar(
        select(User.id).where(or_(User.email == email, User.username == email)).limit(1)
    )
    if existing is not None:
        print("Admin skipped: a user with that email or username already exists.")
        return

    role = session.scalars(select(Role).where(Role.slug == ADMIN_ROLE_SLUG)).one()
    session.add(
        User(
            role=role,
            name="Administrator",
            username=email,  # The admin logs in with DEFAULT_ADMIN_EMAIL.
            # A plain username is fine for the login, but would block saving the user form.
            email=email if "@" in email else None,
            password_hash=hash_password(password.get_secret_value()),
            is_owner=True,
        )
    )
    print("Admin created.")
