"""seed initial roles

Permissions start empty; Task 4 defines the permission identifiers.

Revision ID: 0002
Revises: 0001
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0002"
down_revision: str | Sequence[str] | None = "0001"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(
        """
        INSERT INTO roles (id, name, slug, is_system)
        VALUES (gen_random_uuid(), 'Admin', 'admin', true),
               (gen_random_uuid(), 'Cashier', 'cashier', true)
        """
    )


def downgrade() -> None:
    op.execute("DELETE FROM roles WHERE slug IN ('admin', 'cashier')")
