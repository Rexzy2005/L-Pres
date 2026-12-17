"""Original ILMS exchange schema.

Keep this revision self-contained. Later columns, constraints and indexes
belong in their own revisions, not in runtime model imports here.

Revision ID: 0011_ilms_trade
Revises: 0010_ilms_health
"""
from datetime import datetime, timezone
from uuid import uuid4

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0011_ilms_trade"
down_revision = "0010_ilms_health"
branch_labels = None
depends_on = None

metadata = sa.MetaData()
# Reference anchors for earlier revisions; these two tables are never created
# or dropped by this migration.
sa.Table("users", metadata, sa.Column("id", UUID(as_uuid=True), primary_key=True))
sa.Table("ilms_animals", metadata, sa.Column("id", UUID(as_uuid=True), primary_key=True))
now = lambda: datetime.now(timezone.utc)

def identifier():
    return sa.Column("id", UUID(as_uuid=True), primary_key=True, default=uuid4)

def uid(name, target=None, *, nullable=False):
    parts = [sa.ForeignKey(target)] if target else []
    return sa.Column(name, UUID(as_uuid=True), *parts, nullable=nullable)

def word(name, length=100, *, nullable=False, default=None):
    return sa.Column(name, sa.String(length), nullable=nullable, default=default)

def instant(name):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=False, default=now)

def amount(name, *, nullable=False, default=None):
    return sa.Column(name, sa.Numeric(18, 2), nullable=nullable, default=default)

organizations = sa.Table(
    "ilms_trade_organizations", metadata, identifier(), word("name", 150), word("name_key", 150),
    word("district", 100), word("status", 20, default="pending"), word("decision_reason", 1200, nullable=True),
    uid("created_by", "users.id"), uid("reviewed_by", "users.id", nullable=True), instant("created_at"), instant("updated_at"),
    sa.UniqueConstraint("district", "name_key", name="uq_ilms_trade_org_district_name"),
    sa.CheckConstraint("status in ('pending','approved','suspended')", name="ck_ilms_trade_org_status"),
)
members = sa.Table(
    "ilms_trade_members", metadata, identifier(), uid("organization_id", "ilms_trade_organizations.id"),
    uid("user_id", "users.id"), sa.Column("active", sa.Boolean(), nullable=False, default=True), instant("updated_at"),
    sa.UniqueConstraint("organization_id", "user_id", name="uq_ilms_trade_org_user"),
)
sa.Index("uq_ilms_trade_member_active", members.c.user_id, unique=True, postgresql_where=members.c.active)
listings = sa.Table(
    "ilms_trade_listings", metadata, identifier(), uid("owner_id", "users.id"), uid("animal_id", "ilms_animals.id", nullable=True),
    word("district"), word("title", 150), word("resource", 20), word("category", 100),
    word("unit", 25), word("location", 150), word("condition", 1200), word("description", 2000, nullable=True),
    uid("photo_id", nullable=True), amount("asking_price", nullable=True), amount("offered"),
    amount("reserved", default=0), amount("completed", default=0), word("status", 20, default="draft"),
    instant("created_at"), instant("updated_at"),
    sa.CheckConstraint("resource in ('feed','manure','livestock')", name="ck_ilms_trade_listing_resource"),
    sa.CheckConstraint("status in ('draft','active','paused','closed','removed')", name="ck_ilms_trade_listing_status"),
    sa.CheckConstraint("offered > 0 and reserved >= 0 and completed >= 0 and reserved + completed <= offered", name="ck_ilms_trade_listing_inventory"),
    sa.CheckConstraint("(resource = 'livestock') = (animal_id is not null)", name="ck_ilms_trade_listing_animal"),
    sa.CheckConstraint("asking_price is null or asking_price >= 0", name="ck_ilms_trade_listing_price"),
)
sa.Index("ix_ilms_trade_listing_owner", listings.c.owner_id)
sa.Index("ix_ilms_trade_listing_discovery", listings.c.resource, listings.c.status, listings.c.district)
sa.Index(
    "uq_ilms_trade_active_animal_listing", listings.c.animal_id, unique=True,
    postgresql_where=sa.and_(listings.c.animal_id.is_not(None), listings.c.status.in_(["active","paused"])),
)
engagements = sa.Table(
    "ilms_trade_engagements", metadata, identifier(), uid("listing_id", "ilms_trade_listings.id"),
    uid("requester_id", "users.id"), uid("organization_id", "ilms_trade_organizations.id", nullable=True),
    amount("quantity"), amount("completed_quantity", nullable=True), amount("amount", nullable=True), amount("paid", nullable=True),
    word("message", 1200, nullable=True), word("terms", 1000, nullable=True), word("status", 20, default="requested"),
    uid("record_id", nullable=True), instant("created_at"), instant("updated_at"),
    sa.CheckConstraint("quantity > 0 and (completed_quantity is null or (completed_quantity > 0 and completed_quantity <= quantity))", name="ck_ilms_trade_eng_quantity"),
    sa.CheckConstraint("status in ('requested','accepted','declined','cancelled','completed')", name="ck_ilms_trade_eng_status"),
    sa.CheckConstraint("(amount is null or amount >= 0) and (paid is null or (amount is not null and paid >= 0 and paid <= amount))", name="ck_ilms_trade_eng_amount"),
)
sa.Index("ix_ilms_trade_eng_listing", engagements.c.listing_id)
sa.Index("ix_ilms_trade_eng_requester", engagements.c.requester_id)
sa.Index(
    "uq_ilms_trade_engagement_open", engagements.c.listing_id, engagements.c.requester_id, unique=True,
    postgresql_where=engagements.c.status.in_(["requested","accepted"]),
)
complaints = sa.Table(
    "ilms_trade_complaints", metadata, identifier(), uid("listing_id", "ilms_trade_listings.id"),
    uid("engagement_id", "ilms_trade_engagements.id", nullable=True),
    uid("reporter_id", "users.id"), uid("respondent_id", "users.id"),
    word("district"), word("category", 100), word("detail", 2000), word("status", 20, default="submitted"),
    sa.Column("reply_requested", sa.Boolean(), nullable=False, default=False), instant("created_at"), instant("updated_at"),
    sa.CheckConstraint("status in ('submitted','in_review','resolved','dismissed')", name="ck_ilms_trade_complaint_status"),
)
sa.Index("ix_ilms_trade_complaint_queue", complaints.c.district, complaints.c.status)
complaint_updates = sa.Table(
    "ilms_trade_complaint_updates", metadata, identifier(), uid("complaint_id", "ilms_trade_complaints.id"),
    uid("actor_id", "users.id"), word("action", 20), word("note", 2000), instant("created_at"),
)
sa.Index("ix_ilms_trade_complaint_updates", complaint_updates.c.complaint_id)
TABLES = (organizations, members, listings, engagements, complaints, complaint_updates)


def upgrade():
    for table in TABLES:
        table.create(op.get_bind())
        op.execute(f'ALTER TABLE public."{table.name}" ENABLE ROW LEVEL SECURITY')


def downgrade():
    for table in reversed(TABLES):
        table.drop(op.get_bind())
