from collections.abc import Iterable

from app.core.exceptions import forbidden
from app.models.user import User


def ensure_can_grant(actor: User, permissions: Iterable[str]) -> None:
    """Stop staff from handing out, or taking over, more access than they have themselves."""
    if not set(permissions) <= set(actor.role.permissions):
        raise forbidden("You cannot manage access that you do not have yourself")
