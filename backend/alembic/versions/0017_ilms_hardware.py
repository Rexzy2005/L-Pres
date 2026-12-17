"""Add durable native collar settings, dispatch, receipts and read state."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = "0017_ilms_hardware"
down_revision = "0016_ilms_hardware_registry"
branch_labels = None
depends_on = None

SETTINGS = "ilms_hardware_settings"
DISPATCH = "ilms_hardware_dispatch"
RECEIPTS = "ilms_hardware_receipts"
ALERTS = "ilms_hardware_alert_reads"


def uid(name, target=None, *, primary=False, nullable=False, delete="RESTRICT"):
    return sa.Column(name, sa.Uuid(), *([sa.ForeignKey(target, ondelete=delete)] if target else []),
                     primary_key=primary, nullable=nullable)


def time(name, nullable=False):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def upgrade():
    # Use the provider's supported extension in a dedicated schema when not already
    # installed. The core tracking API does not require extension privileges to boot.
    op.execute(sa.text("""
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'postgis')
               AND NOT EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'postgis') THEN
                CREATE SCHEMA IF NOT EXISTS ilms_spatial;
                CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA ilms_spatial;
            END IF;
        END $$
    """))
    events = "ilms_tracker_events"
    for name, kind, bound in (
        ("speed_mps", sa.Float(), "speed_mps BETWEEN 0 AND 150"),
        ("heading_deg", sa.Float(), "heading_deg >= 0 AND heading_deg < 360"),
        ("altitude_m", sa.Float(), "altitude_m BETWEEN -1500 AND 10000"),
        ("satellites", sa.Integer(), "satellites BETWEEN 0 AND 255"),
    ):
        op.add_column(events, sa.Column(name, kind))
        op.create_check_constraint(f"ck_ilms_event_{name}", events, bound)
    device = "ilms_tracker_devices.id"
    op.create_table(SETTINGS, uid("device_id", device, primary=True),
                    sa.Column("desired_version", sa.Integer(), nullable=False),
                    sa.Column("applied_version", sa.Integer(), nullable=False),
                    sa.Column("published_version", sa.Integer(), nullable=False),
                    sa.Column("tracking", pg.JSONB(), nullable=False), sa.Column("preferences", pg.JSONB(), nullable=False))
    op.create_table(DISPATCH, uid("id", primary=True), uid("device_id", device), uid("actor_id", "users.id"),
                    sa.Column("type", sa.String(12), nullable=False), sa.Column("kind", sa.String(28), nullable=False),
                    sa.Column("version", sa.Integer()), time("credential_epoch"),
                    sa.Column("status", sa.String(16), nullable=False),
                    sa.Column("attempts", sa.Integer(), nullable=False), time("next_attempt_at"),
                    time("created_at"), time("updated_at"), time("expires_at"),
                    time("published_at", True), time("acknowledged_at", True), sa.Column("last_error", sa.String(60)),
                    sa.CheckConstraint("type IN ('config','command')", name="ck_ilms_dispatch_type"),
                    sa.CheckConstraint("status IN ('queued','published','succeeded','failed','expired','cancelled')", name="ck_ilms_dispatch_status"),
                    sa.UniqueConstraint("device_id", "version", name="uq_ilms_dispatch_device_config_version"))
    op.create_index("ix_ilms_dispatch_ready", DISPATCH, ["next_attempt_at", "id"],
                    postgresql_where=sa.text("status IN ('queued','published')"))
    op.create_index("ix_ilms_dispatch_device_created", DISPATCH, ["device_id", "created_at", "id"])
    op.create_table(RECEIPTS, uid("id", primary=True), uid("device_id", device),
                    uid("dispatch_id", f"{DISPATCH}.id", nullable=True),
                    sa.Column("type", sa.String(16), nullable=False),
                    sa.Column("external_id", sa.String(100), nullable=False),
                    sa.Column("fingerprint", sa.String(64), nullable=False),
                    time("observed_at"), time("received_at"), sa.Column("result", pg.JSONB(), nullable=False),
                    sa.CheckConstraint("type IN ('config_ack','command_ack','sms_receipt','device_status')", name="ck_ilms_hardware_receipt_type"),
                    sa.UniqueConstraint("device_id", "external_id", name="uq_ilms_hardware_receipt_event"))
    op.create_index("ix_ilms_hardware_receipt_history", RECEIPTS, ["device_id", "type", "observed_at", "id"])
    op.create_table(ALERTS, sa.Column("signal_id", sa.BigInteger(),
                    sa.ForeignKey("ilms_tracking_signals.id", ondelete="CASCADE"), primary_key=True),
                    uid("user_id", "users.id", primary=True, delete="CASCADE"), time("read_at"))
    for table in (SETTINGS, DISPATCH, RECEIPTS, ALERTS):
        op.execute(sa.text(f'ALTER TABLE "{table}" ENABLE ROW LEVEL SECURITY'))


def downgrade():
    for table in (ALERTS, RECEIPTS, DISPATCH, SETTINGS):
        op.drop_table(table)

    for name in ("satellites", "altitude_m", "heading_deg", "speed_mps"):
        op.drop_constraint(f"ck_ilms_event_{name}", "ilms_tracker_events", type_="check")
        op.drop_column("ilms_tracker_events", name)
