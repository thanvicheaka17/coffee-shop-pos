"""announce changes of the menu and the customers to open POS screens

Triggers, so that every way of saving is covered: the API, bulk updates and the seeders.

Revision ID: 0008
Revises: 0007
Create Date: 2027-01-02 10:00:00.000000
"""

from collections.abc import Sequence

from alembic import op

revision: str = "0008"
down_revision: str | Sequence[str] | None = "0007"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None

# The names are the channels in app/core/live.py.
CHANNELS = {
    "menu_changed": (
        "categories",
        "products",
        "product_variants",
        "product_prices",
        "modifier_groups",
        "modifiers",
        "product_modifier_groups",
        "settings",
    ),
    "customers_changed": ("customers",),
}


def upgrade() -> None:
    # PostgreSQL sends it once the transaction is committed, and only once per transaction.
    op.execute(
        """
        CREATE FUNCTION announce_change() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            PERFORM pg_notify(TG_ARGV[0], '');
            RETURN NULL;
        END
        $$
        """
    )
    for channel, tables in CHANNELS.items():
        for table in tables:
            op.execute(
                f"CREATE TRIGGER announce_change AFTER INSERT OR UPDATE OR DELETE ON {table} "
                f"FOR EACH STATEMENT EXECUTE FUNCTION announce_change('{channel}')"
            )


def downgrade() -> None:
    for tables in CHANNELS.values():
        for table in tables:
            op.execute(f"DROP TRIGGER announce_change ON {table}")
    op.execute("DROP FUNCTION announce_change()")
