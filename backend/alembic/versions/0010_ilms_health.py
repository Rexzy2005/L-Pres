"""ILMS animal-health reports, official advisories and extension workflows."""

import sqlalchemy as sa
from alembic import op

revision = "0010_ilms_health"
down_revision = "0009_ilms_records"
branch_labels = None
depends_on = None


def uid(name, target=None, *, nullable=False, pk=False, **kwargs):
    constraints = (sa.ForeignKey(target),) if target else ()
    return sa.Column(name, sa.Uuid(), *constraints, nullable=nullable, primary_key=pk, **kwargs)


def word(name, size, *, nullable=False):
    return sa.Column(name, sa.String(size), nullable=nullable)


def stamp(name, *, nullable=True, default=False):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable,
                     server_default=sa.func.now() if default else None)


def notes(name, *, nullable=True):
    return sa.Column(name, sa.Text(), nullable=nullable)


def person(name, *, nullable=False):
    return uid(name, "users.id", nullable=nullable)


def table(name, *fields, identified=True):
    if identified:
        fields = (uid("id", pk=True), stamp("created_at", nullable=False, default=True), *fields)
    op.create_table(name, *fields)
    op.execute(f'ALTER TABLE "{name}" ENABLE ROW LEVEL SECURITY')


def upgrade():
    table("ilms_illness_reports",
          person("farmer_id"), uid("farm_id", "ilms_farms.id"), uid("animal_id", "ilms_animals.id"),
          word("district", 100), word("locality", 120, nullable=True), notes("symptoms", nullable=False),
          sa.Column("affected_count", sa.Integer(), nullable=False),
          sa.Column("mortality_count", sa.Integer(), nullable=False), stamp("onset_at", nullable=False),
          word("urgency", 20), notes("description"), sa.Column("risk_flags", sa.JSON(), nullable=False),
          sa.Column("attachment_ids", sa.JSON(), nullable=False),
          sa.CheckConstraint("affected_count > 0 AND mortality_count BETWEEN 0 AND affected_count", name="ck_ilms_illness_counts"))
    table("ilms_health_cases",
          uid("report_id", "ilms_illness_reports.id", unique=True), person("officer_id", nullable=True),
          person("extension_id", nullable=True), word("status", 24), word("clinical_status", 32),
          person("verified_by", nullable=True), stamp("resolved_at"), notes("observation"), notes("outcome"),
          sa.CheckConstraint("status IN ('submitted','in_review','awaiting_information','referred','resolved')",
                             name="ck_ilms_health_case_status"),
          sa.CheckConstraint("clinical_status IN ('not_evaluated','suspected','professionally_verified')",
                             name="ck_ilms_health_clinical_status"))
    table("ilms_health_risk_rules", sa.Column("district", sa.String(100), primary_key=True),
          sa.Column("affected_threshold", sa.Integer(), nullable=False),
          sa.Column("mortality_threshold", sa.Integer(), nullable=False), person("reviewed_by"),
          sa.CheckConstraint("affected_threshold > 0 AND mortality_threshold > 0", name="ck_ilms_health_thresholds"),
          identified=False)
    table("ilms_disease_advisories",
          word("title", 180), word("source_name", 200), word("source_reference", 500), word("district", 100),
          word("locality", 120, nullable=True), sa.Column("species", sa.JSON(), nullable=False), word("audience", 20),
          word("severity", 20), notes("guidance", nullable=False), word("status", 24),
          stamp("expires_at", nullable=False), person("drafted_by"), person("approved_by", nullable=True),
          person("published_by", nullable=True), stamp("published_at"),
          uid("supersedes_id", "ilms_disease_advisories.id", nullable=True), notes("change_reason"),
          sa.CheckConstraint("status IN ('draft','approved','published','withdrawn','superseded')",
                             name="ck_ilms_advisory_status"))
    table("ilms_advisory_receipts",
          uid("advisory_id", "ilms_disease_advisories.id", pk=True),
          uid("recipient_id", "users.id", pk=True), word("eligibility_basis", 32),
          stamp("available_at", nullable=False), stamp("viewed_at"), stamp("acknowledged_at"), identified=False)
    table("ilms_extension_assignments",
          person("farmer_id"), person("worker_id"), word("district", 100), person("assigned_by"),
          stamp("ended_at"))
    table("ilms_support_requests",
          person("farmer_id"), person("worker_id", nullable=True), word("district", 100),
          word("category", 32), notes("description", nullable=False), word("status", 24),
          uid("case_id", "ilms_health_cases.id", nullable=True),
          notes("outcome"), stamp("resolved_at"),
          sa.CheckConstraint("status IN ('submitted','assigned','in_progress','awaiting_farmer','referred','resolved','closed')",
                             name="ck_ilms_support_status"))
    table("ilms_extension_activities",
          person("farmer_id"), person("worker_id"), word("district", 100),
          uid("support_id", "ilms_support_requests.id", nullable=True),
          uid("case_id", "ilms_health_cases.id", nullable=True), word("kind", 24), word("title", 180),
          notes("note"), word("consent_reference", 200, nullable=True), stamp("due_at"),
          word("status", 24), notes("outcome"), stamp("completed_at"),
          sa.CheckConstraint("status IN ('pending','completed','cancelled')", name="ck_ilms_extension_activity_status"))
    table("ilms_veterinary_directory",
          person("user_id", nullable=True), word("district", 100), word("name", 160), word("practice", 160),
          word("credential_reference", 200), word("public_contact", 180), word("status", 20),
          person("submitted_by"), person("reviewed_by", nullable=True), notes("review_note"),
          sa.CheckConstraint("status IN ('pending','approved','declined','revoked')", name="ck_ilms_vet_status"))
    table("ilms_extension_resources",
          word("district", 100), word("kind", 16), word("title", 180), notes("description", nullable=False),
          word("source_reference", 500), stamp("scheduled_at"), person("owner_id"),
          word("status", 20), person("reviewed_by", nullable=True),
          sa.CheckConstraint("status IN ('pending','approved','withdrawn')", name="ck_ilms_resource_status"),
          sa.CheckConstraint("kind IN ('guide','workshop')", name="ck_ilms_resource_kind"))
    table("ilms_health_workflow_events",
          word("resource_type", 30), uid("resource_id"), person("actor_id"),
          word("action", 32), notes("note"))
    for table_name, key, cols in (
        ("ilms_illness_reports", "illness_farmer", ["farmer_id", "created_at"]),
        ("ilms_illness_reports", "illness_district", ["district", "created_at"]),
        ("ilms_health_cases", "case_officer", ["officer_id", "status"]),
        ("ilms_health_cases", "case_extension", ["extension_id", "status"]),
        ("ilms_disease_advisories", "advisory_district", ["district", "status", "expires_at"]),
        ("ilms_advisory_receipts", "advisory_recipient", ["recipient_id", "available_at"]),
        ("ilms_extension_assignments", "extension_worker", ["worker_id", "ended_at"]),
        ("ilms_support_requests", "support_owner", ["farmer_id", "created_at"]),
        ("ilms_support_requests", "support_worker", ["worker_id", "status"]),
        ("ilms_support_requests", "support_district", ["district", "status"]),
        ("ilms_extension_activities", "extension_activity_worker", ["worker_id", "status", "due_at"]),
        ("ilms_veterinary_directory", "vet_district", ["district", "status"]),
        ("ilms_extension_resources", "resource_district", ["district", "status"]),
        ("ilms_health_workflow_events", "health_workflow_resource", ["resource_type", "resource_id", "created_at"]),
    ):
        op.create_index("ix_ilms_" + key, table_name, cols)
    op.create_index("uq_ilms_extension_assignment_active", "ilms_extension_assignments", ["farmer_id", "district"],
                    unique=True, postgresql_where=sa.text("ended_at IS NULL"))


def downgrade():
    for name in ("ilms_health_workflow_events", "ilms_extension_resources", "ilms_veterinary_directory",
                 "ilms_extension_activities", "ilms_support_requests", "ilms_extension_assignments",
                 "ilms_advisory_receipts", "ilms_disease_advisories", "ilms_health_risk_rules",
                 "ilms_health_cases", "ilms_illness_reports"):
        op.drop_table(name)
