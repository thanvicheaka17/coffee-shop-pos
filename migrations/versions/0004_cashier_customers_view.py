"""let cashiers view customers

Revision ID: 0004
Revises: 0003
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0004"
down_revision: str | None = "0003"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    # An empty role is left alone: the seeder fills it with the full default list.
    op.execute(
        """
        UPDATE roles SET permissions = permissions || '["customers.view"]'::jsonb
        WHERE slug = 'cashier' AND permissions <> '[]'::jsonb
          AND NOT permissions @> '["customers.view"]'::jsonb
        """
    )


def downgrade() -> None:
    op.execute(
        "UPDATE roles SET permissions = permissions - 'customers.view' WHERE slug = 'cashier'"
    )
