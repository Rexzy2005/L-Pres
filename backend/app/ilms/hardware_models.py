"""Native collar operational records; the existing tracker is authoritative."""
from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Index, Integer, String, UniqueConstraint, Uuid, text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from app.database.base import Base

DEVICE = "ilms_tracker_devices.id"
TIME = DateTime(timezone=True)


class NativeSettings(Base):
    __tablename__ = "ilms_hardware_settings"
    device_id: Mapped[UUID] = mapped_column(ForeignKey(DEVICE, ondelete="RESTRICT"), primary_key=True)
    desired_version: Mapped[int] = mapped_column(Integer, default=0)
    applied_version: Mapped[int] = mapped_column(Integer, default=0)
    published_version: Mapped[int] = mapped_column(Integer, default=0)
    tracking: Mapped[dict] = mapped_column(JSONB, default=dict)
    preferences: Mapped[dict] = mapped_column(JSONB, default=dict)


class HardwareDispatch(Base):
    __tablename__ = "ilms_hardware_dispatch"
    __table_args__ = (
        CheckConstraint("type IN ('config','command')", name="ck_ilms_dispatch_type"),
        CheckConstraint("status IN ('queued','published','succeeded','failed','expired','cancelled')",
                        name="ck_ilms_dispatch_status"),
        UniqueConstraint("device_id", "version", name="uq_ilms_dispatch_device_config_version"),
        Index("ix_ilms_dispatch_ready", "next_attempt_at", "id",
              postgresql_where=text("status IN ('queued','published')")),
        Index("ix_ilms_dispatch_device_created", "device_id", "created_at", "id"),
    )
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    device_id: Mapped[UUID] = mapped_column(ForeignKey(DEVICE, ondelete="RESTRICT"))
    actor_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"))
    type: Mapped[str] = mapped_column(String(12))
    kind: Mapped[str] = mapped_column(String(28))
    version: Mapped[int | None] = mapped_column(Integer)
    credential_epoch: Mapped[datetime] = mapped_column(TIME)
    status: Mapped[str] = mapped_column(String(16), default="queued")
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    next_attempt_at: Mapped[datetime] = mapped_column(TIME)
    created_at: Mapped[datetime] = mapped_column(TIME)
    updated_at: Mapped[datetime] = mapped_column(TIME)
    expires_at: Mapped[datetime] = mapped_column(TIME)
    published_at: Mapped[datetime | None] = mapped_column(TIME)
    acknowledged_at: Mapped[datetime | None] = mapped_column(TIME)
    last_error: Mapped[str | None] = mapped_column(String(60))


class HardwareReceipt(Base):
    __tablename__ = "ilms_hardware_receipts"
    __table_args__ = (
        CheckConstraint("type IN ('config_ack','command_ack','sms_receipt','device_status')", name="ck_ilms_hardware_receipt_type"),
        UniqueConstraint("device_id", "external_id", name="uq_ilms_hardware_receipt_event"),
        Index("ix_ilms_hardware_receipt_history", "device_id", "type", "observed_at", "id"),
    )
    id: Mapped[UUID] = mapped_column(Uuid, primary_key=True, default=uuid4)
    device_id: Mapped[UUID] = mapped_column(ForeignKey(DEVICE, ondelete="RESTRICT"))
    dispatch_id: Mapped[UUID | None] = mapped_column(ForeignKey("ilms_hardware_dispatch.id", ondelete="RESTRICT"))
    type: Mapped[str] = mapped_column(String(16))
    external_id: Mapped[str] = mapped_column(String(100))
    fingerprint: Mapped[str] = mapped_column(String(64))
    observed_at: Mapped[datetime] = mapped_column(TIME)
    received_at: Mapped[datetime] = mapped_column(TIME)
    result: Mapped[dict] = mapped_column(JSONB, default=dict)


class HardwareAlertRead(Base):
    __tablename__ = "ilms_hardware_alert_reads"
    signal_id: Mapped[int] = mapped_column(ForeignKey("ilms_tracking_signals.id", ondelete="CASCADE"), primary_key=True)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    read_at: Mapped[datetime] = mapped_column(TIME)
