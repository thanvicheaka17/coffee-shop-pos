"""protect the default admin

Revision ID: 0006
Revises: 0005
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0006"
down_revision: str | None = "0005"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("is_owner", sa.Boolean(), server_default="false", nullable=False),
    )
    # The first admin of a shop that is already running. New shops get theirs from the seeder.
    op.execute(
        """
        UPDATE users SET is_owner = true WHERE id = (
            SELECT users.id FROM users JOIN roles ON roles.id = users.role_id
            WHERE roles.slug = 'admin' AND users.is_active
            ORDER BY users.created_at, users.id LIMIT 1
        )
        """
    )
    op.create_index(
        "uq_users_one_owner",
        "users",
        ["is_owner"],
        unique=True,
        postgresql_where=sa.text("is_owner"),
    )


def downgrade() -> None:
    op.drop_index("uq_users_one_owner", table_name="users")
    op.drop_column("users", "is_owner")
