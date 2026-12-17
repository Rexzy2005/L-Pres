"""Require intentional sharing before a resource listing has a public preview."""
from uuid import UUID, uuid5

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID as PgUUID

revision = "0014_ilms_public_market"
down_revision = "0013_ilms_comms"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("ilms_trade_listings", sa.Column(
        "catalogue_visible", sa.Boolean(), server_default=sa.false(), nullable=False,
    ))
    op.create_index(
        "ix_ilms_trade_catalogue_available", "ilms_trade_listings", ["created_at", "id"],
        postgresql_where=sa.text("catalogue_visible AND status = 'active'"),
    )
    # Only the explicitly approved fictional pitch inventory may be backfilled.
    # Exact fixture IDs, expected owners, and the display marker all must match.
    namespace = UUID("f1813a49-ed2f-4b3f-80a4-947d61897aac")
    farmer = uuid5(namespace, "user/farmer")
    crop = uuid5(namespace, "user/crop")
    fixture_owners = {
        "composted-cattle": farmer, "goat-manure": farmer, "poultry-litter": farmer,
        "bulk-manure": farmer, "maize-stover": crop, "groundnut-haulms": crop,
        "sorghum-straw": crop, "goat-lot": farmer,
    }
    listings = sa.table("ilms_trade_listings", sa.column("catalogue_visible", sa.Boolean),
                        sa.column("id", PgUUID(as_uuid=True)), sa.column("owner_id", PgUUID(as_uuid=True)),
                        sa.column("title", sa.String))
    for slug, owner in fixture_owners.items():
        op.execute(listings.update().where(
            listings.c.id == uuid5(namespace, slug),
            listings.c.owner_id == owner,
            listings.c.title.like("% [Demo]"),
        ).values(catalogue_visible=True))


def downgrade() -> None:
    op.drop_index("ix_ilms_trade_catalogue_available", table_name="ilms_trade_listings")
    op.drop_column("ilms_trade_listings", "catalogue_visible")
