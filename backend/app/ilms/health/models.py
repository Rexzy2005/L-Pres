"""Animal illness, official advisory, and extension persistence."""
from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import DateTime, ForeignKey, Integer, JSON, String, Text, Uuid, func
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class Identified:
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class IllnessReport(Identified, Base):
    __tablename__ = "ilms_illness_reports"
    farmer_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    farm_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_farms.id"))
    animal_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_animals.id"))
    district: Mapped[str] = mapped_column(String(100))
    locality: Mapped[str | None] = mapped_column(String(120))
    symptoms: Mapped[str] = mapped_column(Text)
    affected_count: Mapped[int] = mapped_column(Integer)
    mortality_count: Mapped[int] = mapped_column(Integer)
    onset_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    urgency: Mapped[str] = mapped_column(String(20))
    description: Mapped[str | None] = mapped_column(Text)
    risk_flags: Mapped[list] = mapped_column(JSON)
    attachment_ids: Mapped[list] = mapped_column(JSON)


class HealthCase(Identified, Base):
    __tablename__ = "ilms_health_cases"
    report_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_illness_reports.id"), unique=True)
    officer_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    extension_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(String(24))
    clinical_status: Mapped[str] = mapped_column(String(32))
    verified_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    observation: Mapped[str | None] = mapped_column(Text)
    outcome: Mapped[str | None] = mapped_column(Text)


class HealthRiskRule(Base):
    __tablename__ = "ilms_health_risk_rules"
    district: Mapped[str] = mapped_column(String(100), primary_key=True)
    affected_threshold: Mapped[int] = mapped_column(Integer)
    mortality_threshold: Mapped[int] = mapped_column(Integer)
    reviewed_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))


class DiseaseAdvisory(Identified, Base):
    __tablename__ = "ilms_disease_advisories"
    title: Mapped[str] = mapped_column(String(180))
    source_name: Mapped[str] = mapped_column(String(200))
    source_reference: Mapped[str] = mapped_column(String(500))
    district: Mapped[str] = mapped_column(String(100))
    locality: Mapped[str | None] = mapped_column(String(120))
    species: Mapped[list] = mapped_column(JSON)
    audience: Mapped[str] = mapped_column(String(20))
    severity: Mapped[str] = mapped_column(String(20))
    guidance: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(24))
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    drafted_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    approved_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    published_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    supersedes_id: Mapped[UUID | None] = mapped_column(ForeignKey("ilms_disease_advisories.id"))
    change_reason: Mapped[str | None] = mapped_column(Text)


class AdvisoryReceipt(Base):
    __tablename__ = "ilms_advisory_receipts"
    advisory_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_disease_advisories.id"), primary_key=True)
    recipient_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    eligibility_basis: Mapped[str] = mapped_column(String(32))
    available_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    viewed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    acknowledged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ExtensionAssignment(Identified, Base):
    __tablename__ = "ilms_extension_assignments"
    farmer_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    worker_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    district: Mapped[str] = mapped_column(String(100))
    assigned_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SupportRequest(Identified, Base):
    __tablename__ = "ilms_support_requests"
    farmer_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    worker_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    district: Mapped[str] = mapped_column(String(100))
    category: Mapped[str] = mapped_column(String(32))
    case_id: Mapped[UUID | None] = mapped_column(ForeignKey("ilms_health_cases.id"))
    description: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(24))
    outcome: Mapped[str | None] = mapped_column(Text)
    resolved_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class ExtensionActivity(Identified, Base):
    __tablename__ = "ilms_extension_activities"
    farmer_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    worker_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    district: Mapped[str] = mapped_column(String(100))
    support_id: Mapped[UUID | None] = mapped_column(ForeignKey("ilms_support_requests.id"))
    case_id: Mapped[UUID | None] = mapped_column(ForeignKey("ilms_health_cases.id"))
    kind: Mapped[str] = mapped_column(String(24))
    title: Mapped[str] = mapped_column(String(180))
    note: Mapped[str | None] = mapped_column(Text)
    consent_reference: Mapped[str | None] = mapped_column(String(200))
    due_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(24))
    outcome: Mapped[str | None] = mapped_column(Text)
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class VeterinaryEntry(Identified, Base):
    __tablename__ = "ilms_veterinary_directory"
    user_id: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    district: Mapped[str] = mapped_column(String(100))
    name: Mapped[str] = mapped_column(String(160))
    practice: Mapped[str] = mapped_column(String(160))
    credential_reference: Mapped[str] = mapped_column(String(200))
    public_contact: Mapped[str] = mapped_column(String(180))
    status: Mapped[str] = mapped_column(String(20))
    submitted_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    reviewed_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    review_note: Mapped[str | None] = mapped_column(Text)


class ExtensionResource(Identified, Base):
    __tablename__ = "ilms_extension_resources"
    district: Mapped[str] = mapped_column(String(100))
    kind: Mapped[str] = mapped_column(String(16))
    title: Mapped[str] = mapped_column(String(180))
    description: Mapped[str] = mapped_column(Text)
    source_reference: Mapped[str] = mapped_column(String(500))
    scheduled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    status: Mapped[str] = mapped_column(String(20))
    reviewed_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))


class WorkflowEvent(Identified, Base):
    __tablename__ = "ilms_health_workflow_events"
    resource_type: Mapped[str] = mapped_column(String(30))
    resource_id: Mapped[UUID] = mapped_column(Uuid)
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    action: Mapped[str] = mapped_column(String(32))
    note: Mapped[str | None] = mapped_column(Text)
