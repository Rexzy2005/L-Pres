"""Bind native hardware and one-time claim credentials to approved trackers."""
from alembic import op

revision = "0016_ilms_hardware_registry"
down_revision = "0015_ilms_geofence"
branch_labels = None
depends_on = None


def upgrade():
    op.execute("""CREATE TABLE ilms_hardware_registry (
        device_id uuid PRIMARY KEY REFERENCES ilms_tracker_devices(id) ON DELETE RESTRICT,
        hardware_uid varchar(120) UNIQUE NOT NULL, display_name varchar(120) NOT NULL,
        model varchar(120), hardware_version varchar(64), firmware_version varchar(64),
        mqtt_identity varchar(120) UNIQUE,
        intended_owner_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        provisioned_by uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
        provisioned_at timestamptz NOT NULL, updated_at timestamptz NOT NULL,
        registration_code_digest varchar(64) UNIQUE, claim_secret_hash varchar(255),
        claim_issued_at timestamptz NOT NULL, claim_expires_at timestamptz NOT NULL,
        claim_attempts integer NOT NULL DEFAULT 0, claim_locked_until timestamptz,
        claimed_by uuid REFERENCES users(id) ON DELETE RESTRICT, claimed_at timestamptz,
        CONSTRAINT ck_ilms_hardware_claim_attempts CHECK (claim_attempts BETWEEN 0 AND 5),
        CONSTRAINT ck_ilms_hardware_claim_state CHECK (
            (claimed_at IS NULL AND claimed_by IS NULL AND registration_code_digest IS NOT NULL AND claim_secret_hash IS NOT NULL)
            OR (claimed_at IS NOT NULL AND claimed_by IS NOT NULL AND registration_code_digest IS NULL AND claim_secret_hash IS NULL)
        )
    )""")
    op.execute("ALTER TABLE ilms_hardware_registry ENABLE ROW LEVEL SECURITY")


def downgrade():
    op.drop_table("ilms_hardware_registry")
