"""Migrate legacy safe zones to versioned geofences and durable transitions."""
from alembic import op
import sqlalchemy as sa

revision = "0015_ilms_geofence"
down_revision = "0014_ilms_public_market"
branch_labels = None
depends_on = None

DDL = (
    """CREATE TABLE ilms_geofences (
       id uuid PRIMARY KEY, farm_id uuid NOT NULL REFERENCES ilms_farms(id) ON DELETE RESTRICT,
       name varchar(120) NOT NULL, description varchar(500), shape varchar(12) NOT NULL,
       latitude double precision, longitude double precision, radius_m double precision, boundary jsonb,
       enabled boolean NOT NULL DEFAULT true, tolerance_m double precision NOT NULL DEFAULT 15,
       confirm_fixes integer NOT NULL DEFAULT 3, version integer NOT NULL DEFAULT 1,
       updated_at timestamptz NOT NULL,
       CHECK ((shape='circle' AND latitude IS NOT NULL AND longitude IS NOT NULL AND radius_m IS NOT NULL AND radius_m>0 AND boundary IS NULL)
            OR (shape='polygon' AND boundary IS NOT NULL AND latitude IS NULL AND longitude IS NULL AND radius_m IS NULL)),
       CHECK (tolerance_m BETWEEN 0 AND 1000 AND confirm_fixes BETWEEN 1 AND 20 AND version>0)
    )""",
    "CREATE INDEX ix_ilms_geofences_farm_id ON ilms_geofences(farm_id)",
    """CREATE TABLE ilms_geofence_assignments (
       id uuid PRIMARY KEY, device_id uuid NOT NULL REFERENCES ilms_tracker_devices(id) ON DELETE RESTRICT,
       fence_id uuid NOT NULL REFERENCES ilms_geofences(id) ON DELETE RESTRICT,
       assigned_at timestamptz NOT NULL, ended_at timestamptz, CHECK (ended_at IS NULL OR ended_at >= assigned_at)
    )""",
    "CREATE INDEX ix_ilms_geofence_assignments_device_id ON ilms_geofence_assignments(device_id)",
    "CREATE UNIQUE INDEX uq_ilms_geofence_active_assignment ON ilms_geofence_assignments(device_id) WHERE ended_at IS NULL",
    """CREATE TABLE ilms_geofence_states (
       device_id uuid PRIMARY KEY REFERENCES ilms_tracker_devices(id) ON DELETE RESTRICT,
       association_id uuid NOT NULL REFERENCES ilms_tracker_associations(id) ON DELETE RESTRICT,
       fence_id uuid NOT NULL REFERENCES ilms_geofences(id) ON DELETE RESTRICT,
       version integer NOT NULL CHECK (version>0), confirmed varchar(12) NOT NULL CHECK (confirmed IN ('inside','outside','unknown')),
       candidate varchar(12) CHECK (candidate IN ('inside','outside')),
       consecutive integer NOT NULL CHECK (consecutive BETWEEN 0 AND 20), relation varchar(12) CHECK (relation IN ('inside','outside')),
       evaluated_at timestamptz NOT NULL, transition_at timestamptz, signed_distance_m double precision NOT NULL,
       effective_tolerance_m double precision
    )""",
    """CREATE TABLE ilms_geofence_events (
       id bigserial PRIMARY KEY, device_id uuid NOT NULL REFERENCES ilms_tracker_devices(id) ON DELETE RESTRICT,
       association_id uuid NOT NULL REFERENCES ilms_tracker_associations(id) ON DELETE RESTRICT,
       fence_id uuid NOT NULL REFERENCES ilms_geofences(id) ON DELETE RESTRICT,
       version integer NOT NULL CHECK (version>0), direction varchar(8) NOT NULL CHECK (direction IN ('entry','exit')),
       cloud_event_id bigint UNIQUE REFERENCES ilms_tracker_events(id) ON DELETE RESTRICT, occurred_at timestamptz NOT NULL,
       latitude double precision NOT NULL CHECK(latitude BETWEEN -90 AND 90),
       longitude double precision NOT NULL CHECK(longitude BETWEEN -180 AND 180),
       accuracy_m double precision CHECK(accuracy_m>=0), signed_distance_m double precision NOT NULL, alert_id uuid
    )""",
    "CREATE INDEX ix_ilms_geofence_events_match ON ilms_geofence_events(device_id, association_id, fence_id, version, direction, occurred_at)",
    "CREATE INDEX ix_ilms_geofence_events_cursor ON ilms_geofence_events(device_id,id)",
    """CREATE TABLE ilms_local_geofence_events (
       id bigserial PRIMARY KEY, device_id uuid NOT NULL REFERENCES ilms_tracker_devices(id) ON DELETE RESTRICT,
       association_id uuid NOT NULL REFERENCES ilms_tracker_associations(id) ON DELETE RESTRICT,
       local_event_id varchar(100) NOT NULL, reported_fence_id uuid NOT NULL, version integer NOT NULL CHECK(version>0),
       direction varchar(8) NOT NULL CHECK(direction IN ('entry','exit')), fingerprint varchar(64) NOT NULL,
       occurred_at timestamptz NOT NULL, received_at timestamptz NOT NULL,
       latitude double precision NOT NULL CHECK(latitude BETWEEN -90 AND 90),
       longitude double precision NOT NULL CHECK(longitude BETWEEN -180 AND 180),
       accuracy_m double precision CHECK(accuracy_m>=0), reported_distance_m double precision CHECK(reported_distance_m>=0),
       buffered boolean NOT NULL, status varchar(28) NOT NULL CHECK(status IN (
          'stale_assignment','version_mismatch','uncertain','contradictory','matched','device_only','historical','duplicate_transition')),
       transition_id bigint UNIQUE REFERENCES ilms_geofence_events(id) ON DELETE RESTRICT,
       CONSTRAINT uq_ilms_local_geofence_msg UNIQUE(device_id,local_event_id)
    )""",
    "CREATE INDEX ix_ilms_local_geofence_events_cursor ON ilms_local_geofence_events(device_id,id)",
)
TABLES = ("ilms_geofences","ilms_geofence_assignments","ilms_geofence_states","ilms_geofence_events","ilms_local_geofence_events")

def upgrade():
    for statement in DDL:
        op.execute(statement)
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
    op.add_column("ilms_tracker_zones",sa.Column("fence_id",sa.Uuid()))
    op.add_column("ilms_tracker_zones",sa.Column("assigned_at",sa.DateTime(timezone=True)))
    # Each old zone becomes a private device boundary. Keep its assignment epoch.
    op.execute("""UPDATE ilms_tracker_zones SET fence_id=gen_random_uuid(), assigned_at=updated_at""")
    op.execute("""INSERT INTO ilms_geofences(id,farm_id,name,shape,latitude,longitude,radius_m,tolerance_m,confirm_fixes,updated_at)
        SELECT z.fence_id,d.farm_id,z.name,'circle',z.latitude,z.longitude,z.radius_m,0,1,z.updated_at
        FROM ilms_tracker_zones z JOIN ilms_tracker_devices d ON d.id=z.device_id""")
    op.execute("""INSERT INTO ilms_geofence_assignments(id,device_id,fence_id,assigned_at)
        SELECT gen_random_uuid(),device_id,fence_id,assigned_at FROM ilms_tracker_zones""")
    op.alter_column("ilms_tracker_zones","fence_id",nullable=False)
    op.alter_column("ilms_tracker_zones","assigned_at",nullable=False)
    op.create_foreign_key("fk_ilms_tracker_zone_fence","ilms_tracker_zones","ilms_geofences",["fence_id"],["id"],ondelete="RESTRICT")
    op.create_index("ix_ilms_tracker_zones_fence_id","ilms_tracker_zones",["fence_id"])
    op.drop_constraint("ck_ilms_tracker_zone","ilms_tracker_zones",type_="check")
    for column in ("name","latitude","longitude","radius_m","updated_at"):
        op.drop_column("ilms_tracker_zones",column)

def downgrade():
    # A pre-geofence API cannot represent polygons; refuse a lossy rollback.
    op.execute("""DO $$ BEGIN IF EXISTS(
        SELECT 1 FROM ilms_geofences WHERE shape='polygon'
    ) OR EXISTS (SELECT 1 FROM ilms_local_geofence_events) OR EXISTS (SELECT 1 FROM ilms_geofence_events)
    THEN RAISE EXCEPTION 'Export or retain geofence data before downgrading to legacy safe zones';
    END IF; END $$""")
    for name,datatype in (("name",sa.String(120)),("latitude",sa.Float()),("longitude",sa.Float()),
                         ("radius_m",sa.Float()),("updated_at",sa.DateTime(timezone=True))):
        op.add_column("ilms_tracker_zones",sa.Column(name,datatype))
    op.execute("""UPDATE ilms_tracker_zones z SET name=f.name,latitude=f.latitude,longitude=f.longitude,
                  radius_m=f.radius_m,updated_at=GREATEST(z.assigned_at,f.updated_at)
                  FROM ilms_geofences f WHERE f.id=z.fence_id""")
    for name in ("name","latitude","longitude","radius_m","updated_at"):
        op.alter_column("ilms_tracker_zones",name,nullable=False)
    op.create_check_constraint("ck_ilms_tracker_zone","ilms_tracker_zones",
                               "latitude BETWEEN -90 AND 90 AND longitude BETWEEN -180 AND 180 AND radius_m > 0")
    op.drop_index("ix_ilms_tracker_zones_fence_id",table_name="ilms_tracker_zones")
    op.drop_constraint("fk_ilms_tracker_zone_fence","ilms_tracker_zones",type_="foreignkey")
    op.drop_column("ilms_tracker_zones","assigned_at")
    op.drop_column("ilms_tracker_zones","fence_id")
    for table in reversed(TABLES):
        op.drop_table(table)
