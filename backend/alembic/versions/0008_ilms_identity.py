"""ILMS identity, scoped access, and append-only audit foundation."""
from alembic import op

revision = "0008_ilms_identity"
down_revision = "0007_app_rls"
branch_labels = None
depends_on = None

TABLES = (
    "ilms_profiles", "ilms_auth_sessions", "ilms_recovery", "ilms_auth_throttle",
    "ilms_staff_invitations", "ilms_scope_grants", "ilms_audit_events",
)


def upgrade():
    op.execute("""CREATE TABLE ilms_profiles (
        user_id uuid PRIMARY KEY REFERENCES users(id),
        role varchar(24) NOT NULL CHECK (role IN ('farmer','crop','partner','extension','health','supervisor','value','coordinator','security','admin')),
        district varchar(80), community varchar(120), farm_name varchar(160),
        species jsonb NOT NULL DEFAULT '[]', notification_preferences jsonb NOT NULL DEFAULT '{}',
        language varchar(16) NOT NULL DEFAULT 'English', onboarding_complete boolean NOT NULL DEFAULT false,
        organization varchar(160), phone_verified_at timestamptz, verified_at timestamptz,
        verification_reference varchar(160), privacy_accepted_at timestamptz NOT NULL
    )""")
    op.execute("CREATE INDEX ilms_profiles_role_district_idx ON ilms_profiles (role, district)")
    op.execute("""CREATE TABLE ilms_auth_sessions (
        id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id),
        access_digest varchar(64) NOT NULL UNIQUE, refresh_digest varchar(64) NOT NULL UNIQUE,
        created_at timestamptz NOT NULL, access_expires_at timestamptz NOT NULL,
        refresh_expires_at timestamptz NOT NULL, revoked_at timestamptz
    )""")
    op.execute("CREATE INDEX ix_ilms_auth_sessions_user_id ON ilms_auth_sessions (user_id)")
    op.execute("""CREATE TABLE ilms_recovery (
        id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), code_digest varchar(64) NOT NULL,
        issued_at timestamptz NOT NULL, expires_at timestamptz NOT NULL, consumed_at timestamptz,
        attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0)
    )""")
    op.execute("CREATE INDEX ix_ilms_recovery_user_id ON ilms_recovery (user_id)")
    op.execute("""CREATE TABLE ilms_auth_throttle (
        key varchar(64) PRIMARY KEY, window_started timestamptz NOT NULL,
        attempts integer NOT NULL CHECK (attempts >= 0)
    )""")
    op.execute("""CREATE TABLE ilms_staff_invitations (
        id uuid PRIMARY KEY, issuer_id uuid NOT NULL REFERENCES users(id), phone varchar(32) NOT NULL,
        role varchar(24) NOT NULL CHECK (role IN ('partner','extension','health','supervisor','value','coordinator','security')),
        district varchar(80) NOT NULL, organization varchar(160) NOT NULL,
        token_digest varchar(64) NOT NULL UNIQUE, expires_at timestamptz NOT NULL, accepted_at timestamptz,
        revoked_at timestamptz
    )""")
    op.execute("CREATE INDEX ilms_invitations_issuer_idx ON ilms_staff_invitations (issuer_id)")
    op.execute("""CREATE TABLE ilms_scope_grants (
        id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id),
        granted_by uuid NOT NULL REFERENCES users(id), permission varchar(80) NOT NULL,
        district varchar(80) NOT NULL, created_at timestamptz NOT NULL, revoked_at timestamptz
    )""")
    op.execute("CREATE INDEX ix_ilms_scope_grants_user_id ON ilms_scope_grants (user_id)")
    op.execute("CREATE UNIQUE INDEX ilms_scope_grants_active_idx ON ilms_scope_grants (user_id, permission, district) WHERE revoked_at IS NULL")
    op.execute("""CREATE TABLE ilms_audit_events (
        id uuid PRIMARY KEY, actor_id uuid REFERENCES users(id), action varchar(80) NOT NULL,
        resource_type varchar(80) NOT NULL, resource_id varchar(100), outcome varchar(40) NOT NULL,
        context jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL
    )""")
    op.execute("CREATE INDEX ix_ilms_audit_events_actor_id ON ilms_audit_events (actor_id)")
    op.execute("CREATE INDEX ix_ilms_audit_events_created_at ON ilms_audit_events (created_at)")
    op.execute("""CREATE FUNCTION ilms_audit_append_only() RETURNS trigger LANGUAGE plpgsql
        AS $$ BEGIN RAISE EXCEPTION 'ILMS audit history is append-only'; END; $$""")
    op.execute("""CREATE TRIGGER ilms_audit_no_edit BEFORE UPDATE OR DELETE ON ilms_audit_events
        FOR EACH STATEMENT EXECUTE FUNCTION ilms_audit_append_only()""")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade():
    for table in reversed(TABLES):
        op.drop_table(table)
    op.execute("DROP FUNCTION ilms_audit_append_only()")
