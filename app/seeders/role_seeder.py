from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Role
from app.permissions.definitions import (
    ADMIN_PERMISSIONS,
    ADMIN_ROLE_SLUG,
    CASHIER_PERMISSIONS,
)


def seed_roles(session: Session) -> None:
    """Create the system roles and fill in their permissions. Safe to run repeatedly."""
    admin = _get_or_create(session, slug=ADMIN_ROLE_SLUG, name="Admin")
    # Always synced, so admins receive permissions added in later releases.
    admin.permissions = [p.value for p in ADMIN_PERMISSIONS]

    cashier = _get_or_create(session, slug="cashier", name="Cashier")
    # Only filled when empty, so changes made by an admin are kept.
    if not cashier.permissions:
        cashier.permissions = [p.value for p in CASHIER_PERMISSIONS]


def _get_or_create(session: Session, *, slug: str, name: str) -> Role:
    role = session.scalar(select(Role).where(Role.slug == slug))
    if role is None:
        role = Role(slug=slug, name=name, is_system=True, permissions=[])
        session.add(role)
    return role
