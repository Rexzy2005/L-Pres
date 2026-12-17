"""Vendor-neutral tracking persistence; API scoping is not delegated to the device."""
from datetime import datetime
from uuid import UUID as UUIDType, uuid4

from sqlalchemy import (
    BigInteger, Boolean, CheckConstraint, DateTime, Float, ForeignKey, Index, Integer,
    String, Text, UniqueConstraint, Uuid, text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class TrackerDevice(Base):
    __tablename__ = "ilms_tracker_devices"
    __table_args__ = (CheckConstraint("status IN ('pending','active','suspended','revoked')", name="ck_ilms_tracker_status"),)

    id: Mapped[UUIDType] = mapped_column(Uuid, primary_key=True, default=uuid4)
    farm_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_farms.id", ondelete="RESTRICT"), index=True)
    serial: Mapped[str] = mapped_column(String(120), unique=True)
    capabilities: Mapped[list[str]] = mapped_column(JSONB)
    stale_after_seconds: Mapped[int | None] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(16), default="pending")
    credential_digest: Mapped[str | None] = mapped_column(String(64))
    credential_epoch: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    rate_since: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rate_hits: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class TrackerAssociation(Base):
    __tablename__ = "ilms_tracker_associations"
    __table_args__ = (
        CheckConstraint("ended_at IS NULL OR ended_at >= started_at", name="ck_ilms_pair_interval"),
        CheckConstraint("(animal_id IS NOT NULL) <> (site_name IS NOT NULL)", name="ck_ilms_pair_target"),
        Index("ix_ilms_pair_device_interval", "device_id", "started_at", "ended_at"),
        Index("uq_ilms_pair_active_device", "device_id", unique=True, postgresql_where=text("ended_at IS NULL")),
        Index("uq_ilms_pair_active_animal", "animal_id", unique=True, postgresql_where=text("ended_at IS NULL AND animal_id IS NOT NULL")),
    )

    id: Mapped[UUIDType] = mapped_column(Uuid, primary_key=True, default=uuid4)
    device_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_tracker_devices.id", ondelete="RESTRICT"))
    farm_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_farms.id", ondelete="RESTRICT"))
    animal_id: Mapped[UUIDType | None] = mapped_column(ForeignKey("ilms_animals.id", ondelete="RESTRICT"))
    site_name: Mapped[str | None] = mapped_column(String(120))
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    assigned_by: Mapped[UUIDType] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))


class TrackerEvent(Base):
    __tablename__ = "ilms_tracker_events"
    __table_args__ = (
        UniqueConstraint("device_id", "event_id", name="uq_ilms_device_event"),
        CheckConstraint("latitude BETWEEN -90 AND 90", name="ck_ilms_event_lat"),
        CheckConstraint("longitude BETWEEN -180 AND 180", name="ck_ilms_event_lon"),
        CheckConstraint("battery BETWEEN 0 AND 100", name="ck_ilms_event_battery"),
        CheckConstraint("accuracy_m >= 0", name="ck_ilms_event_accuracy"),
        Index("ix_ilms_event_device_cursor", "device_id", "id"),
        Index("ix_ilms_event_latest", "device_id", "association_id", "kind", "observed_at", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    device_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_tracker_devices.id", ondelete="RESTRICT"))
    association_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_tracker_associations.id", ondelete="RESTRICT"))
    event_id: Mapped[str] = mapped_column(String(100))
    payload_digest: Mapped[str] = mapped_column(String(64))
    kind: Mapped[str] = mapped_column(String(24))
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    accuracy_m: Mapped[float | None] = mapped_column(Float)
    battery: Mapped[int | None] = mapped_column(Integer)
    speed_mps: Mapped[float | None] = mapped_column(Float)
    heading_deg: Mapped[float | None] = mapped_column(Float)
    altitude_m: Mapped[float | None] = mapped_column(Float)
    satellites: Mapped[int | None] = mapped_column(Integer)


class Geofence(Base):
    __tablename__ = "ilms_geofences"
    id: Mapped[UUIDType] = mapped_column(Uuid, primary_key=True, default=uuid4)
    farm_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_farms.id", ondelete="RESTRICT"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    description: Mapped[str | None] = mapped_column(String(500))
    shape: Mapped[str] = mapped_column(String(12))
    latitude: Mapped[float | None] = mapped_column(Float)
    longitude: Mapped[float | None] = mapped_column(Float)
    radius_m: Mapped[float | None] = mapped_column(Float)
    boundary: Mapped[dict | None] = mapped_column(JSONB(none_as_null=True))
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    tolerance_m: Mapped[float] = mapped_column(Float, default=15)
    confirm_fixes: Mapped[int] = mapped_column(Integer, default=3)
    version: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class TrackerZone(Base):
    __tablename__ = "ilms_tracker_zones"
    device_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_tracker_devices.id", ondelete="RESTRICT"), primary_key=True)
    fence_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_geofences.id", ondelete="RESTRICT"), index=True)
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class FenceAssignmentLog(Base):
    __tablename__ = "ilms_geofence_assignments"
    id: Mapped[UUIDType] = mapped_column(Uuid, primary_key=True, default=uuid4)
    device_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_tracker_devices.id", ondelete="RESTRICT"), index=True)
    fence_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_geofences.id", ondelete="RESTRICT"))
    assigned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    ended_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class FenceState(Base):
    __tablename__ = "ilms_geofence_states"
    device_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_tracker_devices.id", ondelete="RESTRICT"), primary_key=True)
    association_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_tracker_associations.id", ondelete="RESTRICT"))
    fence_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_geofences.id", ondelete="RESTRICT"))
    version: Mapped[int] = mapped_column(Integer)
    confirmed: Mapped[str] = mapped_column(String(12))
    candidate: Mapped[str | None] = mapped_column(String(12))
    consecutive: Mapped[int] = mapped_column(Integer)
    relation: Mapped[str | None] = mapped_column(String(12))
    evaluated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    transition_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    signed_distance_m: Mapped[float] = mapped_column(Float)
    effective_tolerance_m: Mapped[float | None] = mapped_column(Float)


class FenceTransition(Base):
    __tablename__ = "ilms_geofence_events"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    device_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_tracker_devices.id", ondelete="RESTRICT"))
    association_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_tracker_associations.id", ondelete="RESTRICT"))
    fence_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_geofences.id", ondelete="RESTRICT"))
    version: Mapped[int] = mapped_column(Integer)
    direction: Mapped[str] = mapped_column(String(8))
    cloud_event_id: Mapped[int | None] = mapped_column(ForeignKey("ilms_tracker_events.id", ondelete="RESTRICT"), unique=True)
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    accuracy_m: Mapped[float | None] = mapped_column(Float)
    signed_distance_m: Mapped[float] = mapped_column(Float)
    alert_id: Mapped[UUIDType | None] = mapped_column(Uuid)


class LocalFenceEvent(Base):
    __tablename__ = "ilms_local_geofence_events"
    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    device_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_tracker_devices.id", ondelete="RESTRICT"))
    association_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_tracker_associations.id", ondelete="RESTRICT"))
    local_event_id: Mapped[str] = mapped_column(String(100))
    reported_fence_id: Mapped[UUIDType] = mapped_column(Uuid)
    version: Mapped[int] = mapped_column(Integer)
    direction: Mapped[str] = mapped_column(String(8))
    fingerprint: Mapped[str] = mapped_column(String(64))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    received_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    latitude: Mapped[float] = mapped_column(Float)
    longitude: Mapped[float] = mapped_column(Float)
    accuracy_m: Mapped[float | None] = mapped_column(Float)
    reported_distance_m: Mapped[float | None] = mapped_column(Float)
    buffered: Mapped[bool] = mapped_column(Boolean)
    status: Mapped[str] = mapped_column(String(28))
    transition_id: Mapped[int | None] = mapped_column(ForeignKey("ilms_geofence_events.id", ondelete="RESTRICT"), unique=True)


class TrackingGrant(Base):
    __tablename__ = "ilms_tracking_grants"

    farm_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_farms.id", ondelete="CASCADE"), primary_key=True)
    officer_id: Mapped[UUIDType] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    precise: Mapped[bool] = mapped_column(Boolean)
    granted_by: Mapped[UUIDType] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    granted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class SecurityIncident(Base):
    __tablename__ = "ilms_security_incidents"
    __table_args__ = (
        CheckConstraint("quantity > 0", name="ck_ilms_incident_qty"),
        CheckConstraint("kind IN ('missing','suspected_theft')", name="ck_ilms_incident_kind"),
        CheckConstraint("status IN ('reported','under_review','follow_up','closed_unresolved','recovered','confirmed_loss','confirmed_theft','withdrawn')", name="ck_ilms_incident_status"),
        Index("ix_ilms_incident_farm_history", "farm_id", "reported_at", "id"),
        Index("uq_ilms_incident_unresolved", "animal_id", unique=True, postgresql_where=text("status IN ('reported','under_review','follow_up','closed_unresolved','confirmed_theft')")),
    )

    id: Mapped[UUIDType] = mapped_column(Uuid, primary_key=True, default=uuid4)
    farm_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_farms.id", ondelete="RESTRICT"))
    animal_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_animals.id", ondelete="RESTRICT"))
    reported_by: Mapped[UUIDType] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    kind: Mapped[str] = mapped_column(String(20))
    quantity: Mapped[int] = mapped_column(Integer)
    status: Mapped[str] = mapped_column(String(24), default="reported")
    observed_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    reported_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class TrackerAudit(Base):
    __tablename__ = "ilms_tracking_audit"
    __table_args__ = (
        Index("ix_ilms_tracking_audit_subject", "resource_type", "resource_id", "at", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    actor_id: Mapped[UUIDType] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    resource_type: Mapped[str] = mapped_column(String(20))
    resource_id: Mapped[UUIDType] = mapped_column(Uuid)
    action: Mapped[str] = mapped_column(String(40))
    note: Mapped[str | None] = mapped_column(Text)
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class TrackerSignal(Base):
    __tablename__ = "ilms_tracking_signals"
    __table_args__ = (
        UniqueConstraint("source_event_id", "kind", name="uq_ilms_tracking_signal_source"),
        Index("ix_ilms_tracking_signal_device", "device_id", "id"),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True, autoincrement=True)
    device_id: Mapped[UUIDType] = mapped_column(ForeignKey("ilms_tracker_devices.id", ondelete="RESTRICT"))
    source_event_id: Mapped[int] = mapped_column(ForeignKey("ilms_tracker_events.id", ondelete="RESTRICT"))
    kind: Mapped[str] = mapped_column(String(24))
    occurred_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
