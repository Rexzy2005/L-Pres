"""Persistent ILMS farm and registry tables; legacy poultry tables stay untouched."""

from datetime import date, datetime, timezone
from decimal import Decimal
from uuid import UUID, uuid4

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, Numeric, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


def now() -> datetime:
    return datetime.now(timezone.utc)


class Id:
    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)


class Timestamp:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)


class IlmsSpecies(Base):
    __tablename__ = "ilms_species"
    code: Mapped[str] = mapped_column(String(24), primary_key=True)
    label: Mapped[str] = mapped_column(String(60))
    production_units: Mapped[dict] = mapped_column(JSONB, default=dict)
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class IlmsFarm(Base, Id, Timestamp):
    __tablename__ = "ilms_farms"
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    district: Mapped[str] = mapped_column(String(100), index=True)
    community: Mapped[str] = mapped_column(String(100))
    farm_type: Mapped[str] = mapped_column(String(24), default="livestock")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    preferences: Mapped[dict] = mapped_column(JSONB, default=dict)


class IlmsFarmAssignment(Base, Timestamp):
    __tablename__ = "ilms_farm_assignments"
    farm_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_farms.id"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    assigned_by: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class IlmsAnimal(Base, Id, Timestamp):
    __tablename__ = "ilms_animals"
    farm_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_farms.id"), index=True)
    species: Mapped[str] = mapped_column(ForeignKey("ilms_species.code"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    kind: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(24), default="active")
    group_id: Mapped[UUID | None] = mapped_column(ForeignKey("ilms_animals.id"), index=True)
    unidentified_count: Mapped[int] = mapped_column(Integer, default=0)
    attributes: Mapped[dict] = mapped_column(JSONB, default=dict)


class IlmsAnimalIdentifier(Base, Id, Timestamp):
    __tablename__ = "ilms_animal_identifiers"
    animal_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_animals.id"), index=True)
    issuer: Mapped[str] = mapped_column(String(100))
    value: Mapped[str] = mapped_column(String(100))
    issuer_normalized: Mapped[str] = mapped_column(String(100))
    value_normalized: Mapped[str] = mapped_column(String(100))
    active: Mapped[bool] = mapped_column(Boolean, default=True)


class IlmsFeedStock(Base, Id, Timestamp):
    __tablename__ = "ilms_feed_stock"
    __table_args__ = (UniqueConstraint("farm_id", "name_normalized", "unit"),)
    farm_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_farms.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    name_normalized: Mapped[str] = mapped_column(String(120))
    unit: Mapped[str] = mapped_column(String(24))
    balance: Mapped[Decimal] = mapped_column(Numeric(15, 3), default=0)
    reorder_level: Mapped[Decimal] = mapped_column(Numeric(15, 3), default=0)


class IlmsFarmRecord(Base, Id, Timestamp):
    __tablename__ = "ilms_farm_records"
    farm_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_farms.id"), index=True)
    animal_id: Mapped[UUID | None] = mapped_column(ForeignKey("ilms_animals.id"), index=True)
    target_animal_id: Mapped[UUID | None] = mapped_column(ForeignKey("ilms_animals.id"))
    stock_id: Mapped[UUID | None] = mapped_column(ForeignKey("ilms_feed_stock.id"))
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    activity: Mapped[str] = mapped_column(String(40), index=True)
    effective_on: Mapped[date] = mapped_column(Date, index=True)
    follow_up_on: Mapped[date | None] = mapped_column(Date)
    quantity: Mapped[Decimal] = mapped_column(Numeric(15, 3), default=1)
    population_delta: Mapped[int] = mapped_column(Integer, default=0)
    unit: Mapped[str | None] = mapped_column(String(24))
    note: Mapped[str | None] = mapped_column(String(500))
    attributes: Mapped[dict] = mapped_column(JSONB, default=dict)


class IlmsRecordCorrection(Base, Id, Timestamp):
    __tablename__ = "ilms_record_corrections"
    record_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_farm_records.id"), index=True)
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    note: Mapped[str] = mapped_column(String(500))
    reason: Mapped[str] = mapped_column(String(500))


class IlmsFinancialEntry(Base, Id, Timestamp):
    __tablename__ = "ilms_financial_entries"
    farm_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_farms.id"), index=True)
    record_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_farm_records.id"), unique=True)
    direction: Mapped[str] = mapped_column(String(8))
    amount: Mapped[Decimal] = mapped_column(Numeric(15, 2))
    settled: Mapped[Decimal] = mapped_column(Numeric(15, 2), default=0)


class IlmsFinancialSettlement(Base, Id, Timestamp):
    __tablename__ = "ilms_financial_settlements"
    entry_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_financial_entries.id"), index=True)
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    effective_on: Mapped[date] = mapped_column(Date)
    amount: Mapped[Decimal] = mapped_column(Numeric(15, 2))
    reason: Mapped[str] = mapped_column(String(240))


class IlmsRecordEvidence(Base, Id, Timestamp):
    __tablename__ = "ilms_record_evidence"
    record_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_farm_records.id"), index=True)
    reviewer_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    correction_id: Mapped[UUID | None] = mapped_column(ForeignKey("ilms_record_corrections.id"))
    reference: Mapped[str] = mapped_column(String(160))


class IlmsCustodyCode(Base, Timestamp):
    __tablename__ = "ilms_custody_codes"
    farm_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_farms.id"), primary_key=True)
    digest: Mapped[str] = mapped_column(String(64), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class IlmsCustodyTransfer(Base, Id, Timestamp):
    __tablename__ = "ilms_custody_transfers"
    source_farm_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_farms.id"), index=True)
    target_farm_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_farms.id"), index=True)
    animal_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_animals.id"), index=True)
    received_animal_id: Mapped[UUID | None] = mapped_column(ForeignKey("ilms_animals.id"))
    quantity: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), default="pending")
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    decided_by: Mapped[UUID | None] = mapped_column(ForeignKey("users.id"))
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class IlmsRecordCommand(Base, Timestamp):
    __tablename__ = "ilms_record_commands"
    farm_id: Mapped[UUID] = mapped_column(ForeignKey("ilms_farms.id"), primary_key=True)
    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    digest: Mapped[str] = mapped_column(String(64))
    resource_id: Mapped[UUID] = mapped_column()


class IlmsRecordAudit(Base, Id, Timestamp):
    __tablename__ = "ilms_record_audit"
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    farm_id: Mapped[UUID | None] = mapped_column(ForeignKey("ilms_farms.id"), index=True)
    resource_id: Mapped[UUID | None] = mapped_column()
    event: Mapped[str] = mapped_column(String(60), index=True)
    metadata_json: Mapped[dict] = mapped_column(JSONB, default=dict)
