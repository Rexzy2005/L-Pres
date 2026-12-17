"""Add ILMS tracker provisioning, telemetry and security-incident records."""
import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql as pg

revision = "0012_ilms_gps"
down_revision = "0011_ilms_trade"
branch_labels = None
depends_on = None

TABLES = (
    "ilms_tracker_devices", "ilms_tracker_associations", "ilms_tracker_events", "ilms_tracker_zones",
    "ilms_tracking_grants", "ilms_security_incidents", "ilms_tracking_audit", "ilms_tracking_signals",
)


def uuid(name, target=None, *, primary=False, null=False, delete="RESTRICT"):
    constraints = (sa.ForeignKey(target, ondelete=delete),) if target else ()
    return sa.Column(name, sa.Uuid(), *constraints, primary_key=primary, nullable=null)


def time(name, *, null=False):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=null)


def upgrade():
    op.create_table("ilms_tracker_devices",
        uuid("id", primary=True), uuid("farm_id", "ilms_farms.id"),
        sa.Column("serial", sa.String(120), nullable=False, unique=True),
        sa.Column("capabilities", pg.JSONB(), nullable=False),
        sa.Column("stale_after_seconds", sa.Integer()),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("credential_digest", sa.String(64)),
        time("credential_epoch"), time("rate_since", null=True),
        sa.Column("rate_hits", sa.Integer(), nullable=False),
        time("created_at"),
        sa.CheckConstraint("status IN ('pending','active','suspended','revoked')", name="ck_ilms_tracker_status"))
    op.create_index("ix_ilms_tracker_devices_farm_id", "ilms_tracker_devices", ["farm_id"])
    op.create_table("ilms_tracker_associations",
        uuid("id", primary=True), uuid("device_id", "ilms_tracker_devices.id"),
        uuid("farm_id", "ilms_farms.id"), uuid("animal_id", "ilms_animals.id", null=True),
        sa.Column("site_name", sa.String(120)),
        time("started_at"), time("ended_at", null=True), uuid("assigned_by", "users.id"),
        sa.CheckConstraint("ended_at IS NULL OR ended_at >= started_at", name="ck_ilms_pair_interval"),
        sa.CheckConstraint("(animal_id IS NOT NULL) <> (site_name IS NOT NULL)", name="ck_ilms_pair_target"))
    op.create_index("ix_ilms_pair_device_interval", "ilms_tracker_associations", ["device_id","started_at","ended_at"])
    op.create_index("uq_ilms_pair_active_device", "ilms_tracker_associations", ["device_id"], unique=True,
                    postgresql_where=sa.text("ended_at IS NULL"))
    op.create_index("uq_ilms_pair_active_animal", "ilms_tracker_associations", ["animal_id"], unique=True,
                    postgresql_where=sa.text("ended_at IS NULL AND animal_id IS NOT NULL"))
    op.create_table("ilms_tracker_events",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        uuid("device_id", "ilms_tracker_devices.id"), uuid("association_id", "ilms_tracker_associations.id"),
        sa.Column("event_id", sa.String(100), nullable=False), sa.Column("payload_digest", sa.String(64), nullable=False),
        sa.Column("kind", sa.String(24), nullable=False), time("observed_at"), time("received_at"),
        sa.Column("latitude", sa.Float()), sa.Column("longitude", sa.Float()),
        sa.Column("accuracy_m", sa.Float()), sa.Column("battery", sa.Integer()),
        sa.UniqueConstraint("device_id", "event_id", name="uq_ilms_device_event"),
        sa.CheckConstraint("latitude BETWEEN -90 AND 90", name="ck_ilms_event_lat"),
        sa.CheckConstraint("longitude BETWEEN -180 AND 180", name="ck_ilms_event_lon"),
        sa.CheckConstraint("battery BETWEEN 0 AND 100", name="ck_ilms_event_battery"),
        sa.CheckConstraint("accuracy_m >= 0", name="ck_ilms_event_accuracy"))
    op.create_index("ix_ilms_event_device_cursor", "ilms_tracker_events", ["device_id","id"])
    op.create_index("ix_ilms_event_latest", "ilms_tracker_events", ["device_id","association_id","kind","observed_at","id"])
    op.create_table("ilms_tracker_zones",
        uuid("device_id", "ilms_tracker_devices.id", primary=True), sa.Column("name", sa.String(120), nullable=False),
        sa.Column("latitude", sa.Float(), nullable=False), sa.Column("longitude", sa.Float(), nullable=False),
        sa.Column("radius_m", sa.Float(), nullable=False), time("updated_at"),
        sa.CheckConstraint("latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180 AND radius_m > 0", name="ck_ilms_tracker_zone"))
    op.create_table("ilms_tracking_grants",
        uuid("farm_id", "ilms_farms.id", primary=True, delete="CASCADE"),
        uuid("officer_id", "users.id", primary=True, delete="CASCADE"),
        sa.Column("precise", sa.Boolean(), nullable=False),
        uuid("granted_by", "users.id"), time("granted_at"), time("revoked_at", null=True))
    op.create_table("ilms_security_incidents",
        uuid("id", primary=True), uuid("farm_id", "ilms_farms.id"), uuid("animal_id", "ilms_animals.id"),
        uuid("reported_by", "users.id"), sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("quantity", sa.Integer(), nullable=False), sa.Column("status", sa.String(24), nullable=False),
        time("observed_at"), time("reported_at"), time("updated_at"),
        sa.CheckConstraint("quantity > 0", name="ck_ilms_incident_qty"),
        sa.CheckConstraint("kind IN ('missing','suspected_theft')", name="ck_ilms_incident_kind"),
        sa.CheckConstraint("status IN ('reported','under_review','follow_up','closed_unresolved','recovered','confirmed_loss','confirmed_theft','withdrawn')",
                           name="ck_ilms_incident_status"))
    op.create_index("ix_ilms_incident_farm_history", "ilms_security_incidents", ["farm_id","reported_at","id"])
    op.create_index("uq_ilms_incident_unresolved", "ilms_security_incidents", ["animal_id"], unique=True,
                    postgresql_where=sa.text("status IN ('reported','under_review','follow_up','closed_unresolved','confirmed_theft')"))
    op.create_table("ilms_tracking_audit",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True), uuid("actor_id", "users.id"),
        sa.Column("resource_type", sa.String(20), nullable=False), uuid("resource_id"),
        sa.Column("action", sa.String(40), nullable=False), sa.Column("note", sa.Text()), time("at"))
    op.create_index("ix_ilms_tracking_audit_subject", "ilms_tracking_audit", ["resource_type","resource_id","at","id"])
    op.create_table("ilms_tracking_signals",
        sa.Column("id", sa.BigInteger(), primary_key=True, autoincrement=True),
        uuid("device_id", "ilms_tracker_devices.id"),
        sa.Column("source_event_id", sa.BigInteger(), sa.ForeignKey("ilms_tracker_events.id", ondelete="RESTRICT"), nullable=False),
        sa.Column("kind", sa.String(24), nullable=False), time("occurred_at"),
        sa.UniqueConstraint("source_event_id", "kind", name="uq_ilms_tracking_signal_source"))
    op.create_index("ix_ilms_tracking_signal_device", "ilms_tracking_signals", ["device_id","id"])
    # Keep trust boundary consistent with core migrations: no blanket public RLS policies.
    for table in TABLES:
        op.execute(sa.text(f'ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY'))


def downgrade():
    for table in reversed(TABLES):
        op.drop_table(table)
