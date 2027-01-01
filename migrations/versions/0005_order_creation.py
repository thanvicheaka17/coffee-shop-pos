"""order numbers, idempotency fingerprint and item positions

Revision ID: 0005
Revises: 0004
"""

from collections.abc import Sequence

import sqlalchemy as sa
from alembic import op

revision: str = "0005"
down_revision: str | None = "0004"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute(sa.schema.CreateSequence(sa.Sequence("order_number_seq")))
    op.add_column(
        "orders", sa.Column("request_hash", sa.String(length=64), nullable=True)
    )
    op.add_column(
        "order_items",
        sa.Column("sort_order", sa.Integer(), server_default="0", nullable=False),
    )


def downgrade() -> None:
    op.drop_column("order_items", "sort_order")
    op.drop_column("orders", "request_hash")
    op.execute(sa.schema.DropSequence(sa.Sequence("order_number_seq")))
