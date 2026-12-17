"""Persistent farm registry, custody, operations, financial ledger and report lineage."""

from alembic import op

revision = "0009_ilms_records"
down_revision = "0008_ilms_identity"
branch_labels = None
depends_on = None

DDL = (
    """CREATE TABLE ilms_species (
      code varchar(24) PRIMARY KEY, label varchar(60) NOT NULL UNIQUE,
      production_units jsonb NOT NULL DEFAULT '{}'::jsonb, active boolean NOT NULL DEFAULT true)""",
    """CREATE TABLE ilms_farms (
      id uuid PRIMARY KEY, owner_id uuid NOT NULL REFERENCES users(id), name varchar(120) NOT NULL,
      district varchar(100) NOT NULL, community varchar(100) NOT NULL, farm_type varchar(24) NOT NULL
      CHECK (farm_type IN ('livestock','crop')), active boolean NOT NULL DEFAULT true,
      preferences jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now())""",
    """CREATE TABLE ilms_farm_assignments (
      farm_id uuid REFERENCES ilms_farms(id), user_id uuid REFERENCES users(id), assigned_by uuid NOT NULL REFERENCES users(id),
      active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (farm_id,user_id))""",
    """CREATE TABLE ilms_animals (
      id uuid PRIMARY KEY, farm_id uuid NOT NULL REFERENCES ilms_farms(id), species varchar(24) NOT NULL REFERENCES ilms_species(code),
      name varchar(120) NOT NULL, kind varchar(16) NOT NULL CHECK (kind IN ('individual','group')),
      status varchar(24) NOT NULL CHECK (status IN ('active','sold','deceased','transferred','lost','archived')),
      group_id uuid REFERENCES ilms_animals(id), unidentified_count integer NOT NULL DEFAULT 0 CHECK (unidentified_count >= 0),
      attributes jsonb NOT NULL DEFAULT '{}'::jsonb, created_at timestamptz NOT NULL DEFAULT now(),
      CHECK ((kind='individual' AND unidentified_count=0) OR (kind='group' AND group_id IS NULL)),
      CHECK (group_id IS NULL OR group_id <> id))""",
    """CREATE TABLE ilms_animal_identifiers (
      id uuid PRIMARY KEY, animal_id uuid NOT NULL REFERENCES ilms_animals(id),
      issuer varchar(100) NOT NULL, value varchar(100) NOT NULL, issuer_normalized varchar(100) NOT NULL,
      value_normalized varchar(100) NOT NULL, active boolean NOT NULL DEFAULT true,
      created_at timestamptz NOT NULL DEFAULT now())""",
    """CREATE TABLE ilms_feed_stock (
      id uuid PRIMARY KEY, farm_id uuid NOT NULL REFERENCES ilms_farms(id), name varchar(120) NOT NULL,
      name_normalized varchar(120) NOT NULL, unit varchar(24) NOT NULL,
      balance numeric(15,3) NOT NULL DEFAULT 0 CHECK (balance >= 0),
      reorder_level numeric(15,3) NOT NULL DEFAULT 0 CHECK (reorder_level >= 0),
      created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (farm_id,name_normalized,unit))""",
    """CREATE TABLE ilms_farm_records (
      id uuid PRIMARY KEY, farm_id uuid NOT NULL REFERENCES ilms_farms(id),
      animal_id uuid REFERENCES ilms_animals(id), target_animal_id uuid REFERENCES ilms_animals(id),
      stock_id uuid REFERENCES ilms_feed_stock(id), actor_id uuid NOT NULL REFERENCES users(id),
      activity varchar(40) NOT NULL, effective_on date NOT NULL, follow_up_on date,
      quantity numeric(15,3) NOT NULL, population_delta integer NOT NULL DEFAULT 0,
      unit varchar(24), note varchar(500), attributes jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now(), CHECK (follow_up_on IS NULL OR follow_up_on >= effective_on))""",
    """CREATE TABLE ilms_record_corrections (
      id uuid PRIMARY KEY, record_id uuid NOT NULL REFERENCES ilms_farm_records(id),
      actor_id uuid NOT NULL REFERENCES users(id), note varchar(500) NOT NULL, reason varchar(500) NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now())""",
    """CREATE TABLE ilms_financial_entries (
      id uuid PRIMARY KEY, farm_id uuid NOT NULL REFERENCES ilms_farms(id),
      record_id uuid NOT NULL UNIQUE REFERENCES ilms_farm_records(id),
      direction varchar(8) NOT NULL CHECK (direction IN ('income','expense')),
      amount numeric(15,2) NOT NULL CHECK (amount > 0),
      settled numeric(15,2) NOT NULL DEFAULT 0 CHECK (settled >= 0 AND settled <= amount),
      created_at timestamptz NOT NULL DEFAULT now())""",
    """CREATE TABLE ilms_financial_settlements (
      id uuid PRIMARY KEY, entry_id uuid NOT NULL REFERENCES ilms_financial_entries(id),
      actor_id uuid NOT NULL REFERENCES users(id), effective_on date NOT NULL, amount numeric(15,2) NOT NULL,
      reason varchar(240) NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), CHECK (amount <> 0))""",
    """CREATE TABLE ilms_record_evidence (
      id uuid PRIMARY KEY, record_id uuid NOT NULL REFERENCES ilms_farm_records(id),
      reviewer_id uuid NOT NULL REFERENCES users(id), correction_id uuid REFERENCES ilms_record_corrections(id),
      reference varchar(160) NOT NULL, created_at timestamptz NOT NULL DEFAULT now())""",
    """CREATE TABLE ilms_custody_codes (
      farm_id uuid PRIMARY KEY REFERENCES ilms_farms(id), digest varchar(64) NOT NULL UNIQUE, expires_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now())""",
    """CREATE TABLE ilms_custody_transfers (
      id uuid PRIMARY KEY, source_farm_id uuid NOT NULL REFERENCES ilms_farms(id),
      target_farm_id uuid NOT NULL REFERENCES ilms_farms(id), animal_id uuid NOT NULL REFERENCES ilms_animals(id),
      received_animal_id uuid REFERENCES ilms_animals(id), quantity integer NOT NULL CHECK (quantity > 0),
      status varchar(16) NOT NULL CHECK (status IN ('pending','accepted','declined','cancelled')),
      actor_id uuid NOT NULL REFERENCES users(id), decided_by uuid REFERENCES users(id), decided_at timestamptz,
      created_at timestamptz NOT NULL DEFAULT now(), CHECK (source_farm_id <> target_farm_id))""",
    """CREATE TABLE ilms_record_commands (
      farm_id uuid REFERENCES ilms_farms(id), key varchar(100), actor_id uuid NOT NULL REFERENCES users(id),
      digest varchar(64) NOT NULL, resource_id uuid NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (farm_id,key))""",
    """CREATE TABLE ilms_record_audit (
      id uuid PRIMARY KEY, actor_id uuid NOT NULL REFERENCES users(id), farm_id uuid REFERENCES ilms_farms(id),
      resource_id uuid, event varchar(60) NOT NULL, metadata_json jsonb NOT NULL DEFAULT '{}'::jsonb,
      created_at timestamptz NOT NULL DEFAULT now())""",
)

TABLES = (
    "ilms_species", "ilms_farms", "ilms_farm_assignments", "ilms_animals", "ilms_animal_identifiers",
    "ilms_feed_stock", "ilms_farm_records", "ilms_record_corrections", "ilms_financial_entries",
    "ilms_financial_settlements", "ilms_record_evidence", "ilms_custody_codes", "ilms_custody_transfers",
    "ilms_record_commands", "ilms_record_audit",
)

INDEXES = (
    "CREATE INDEX ix_ilms_farms_owner ON ilms_farms(owner_id)",
    "CREATE INDEX ix_ilms_farms_district ON ilms_farms(district)",
    "CREATE INDEX ix_ilms_farm_assignments_user ON ilms_farm_assignments(user_id,active)",
    "CREATE INDEX ix_ilms_animals_scope ON ilms_animals(farm_id,species,status,id)",
    "CREATE INDEX ix_ilms_animals_group ON ilms_animals(group_id)",
    "CREATE INDEX ix_ilms_identifiers_animal ON ilms_animal_identifiers(animal_id)",
    "CREATE UNIQUE INDEX uq_ilms_identifiers_active ON ilms_animal_identifiers(issuer_normalized,value_normalized) WHERE active",
    "CREATE INDEX ix_ilms_records_scope ON ilms_farm_records(farm_id,effective_on,id)",
    "CREATE INDEX ix_ilms_records_animal ON ilms_farm_records(animal_id)",
    "CREATE INDEX ix_ilms_corrections_record ON ilms_record_corrections(record_id,created_at)",
    "CREATE INDEX ix_ilms_finance_farm ON ilms_financial_entries(farm_id,created_at)",
    "CREATE INDEX ix_ilms_settlement_entry ON ilms_financial_settlements(entry_id,effective_on)",
    "CREATE INDEX ix_ilms_evidence_record ON ilms_record_evidence(record_id,created_at)",
    "CREATE INDEX ix_ilms_transfer_source ON ilms_custody_transfers(source_farm_id,created_at)",
    "CREATE INDEX ix_ilms_transfer_target ON ilms_custody_transfers(target_farm_id,created_at)",
    "CREATE UNIQUE INDEX uq_ilms_pending_transfer ON ilms_custody_transfers(animal_id) WHERE status='pending'",
    "CREATE INDEX ix_ilms_record_audit_scope ON ilms_record_audit(farm_id,created_at)",
)


def upgrade():
    for statement in DDL + INDEXES:
        op.execute(statement)
    # Mirrors 0007: no policy for unauthenticated public client roles. The trusted
    # server runs the service authorization checks with its configured DB owner role.
    for name in TABLES:
        op.execute(f"ALTER TABLE {name} ENABLE ROW LEVEL SECURITY")
    op.execute("""
        INSERT INTO ilms_species (code,label,production_units) VALUES
         ('cattle','Cattle','{"milk":"litres"}'::jsonb), ('goats','Goats','{"milk":"litres"}'::jsonb),
         ('sheep','Sheep','{"milk":"litres"}'::jsonb), ('poultry','Poultry','{"eggs":"eggs"}'::jsonb),
         ('pigs','Pigs','{}'::jsonb), ('rabbits','Rabbits','{}'::jsonb), ('other','Other approved livestock','{}'::jsonb)
    """)


def downgrade():
    for name in reversed(TABLES):
        op.drop_table(name)
