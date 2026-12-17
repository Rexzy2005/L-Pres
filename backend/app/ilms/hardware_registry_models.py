"""Native hardware identity and claim over the canonical tracker registry."""
from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column

from app.database.base import Base


class HardwareRegistry(Base):
    __tablename__ = "ilms_hardware_registry"
    __table_args__ = (
        CheckConstraint("claim_attempts >= 0 AND claim_attempts <= 5", name="ck_ilms_hardware_claim_attempts"),
        CheckConstraint(
            "(claimed_at IS NULL AND claimed_by IS NULL AND registration_code_digest IS NOT NULL AND claim_secret_hash IS NOT NULL)"
            " OR (claimed_at IS NOT NULL AND claimed_by IS NOT NULL AND registration_code_digest IS NULL AND claim_secret_hash IS NULL)",
            name="ck_ilms_hardware_claim_state",
        ),
    )

    device_id: Mapped[UUID] = mapped_column(Uuid, ForeignKey("ilms_tracker_devices.id", ondelete="RESTRICT"), primary_key=True)
    hardware_uid: Mapped[str] = mapped_column(String(120), unique=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(120))
    model: Mapped[str | None] = mapped_column(String(120))
    hardware_version: Mapped[str | None] = mapped_column(String(64))
    firmware_version: Mapped[str | None] = mapped_column(String(64))
    mqtt_identity: Mapped[str | None] = mapped_column(String(120), unique=True)
    intended_owner_id: Mapped[UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="RESTRICT"))
    provisioned_by: Mapped[UUID] = mapped_column(Uuid, ForeignKey("users.id", ondelete="RESTRICT"))
    provisioned_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    registration_code_digest: Mapped[str | None] = mapped_column(String(64), unique=True)
    claim_secret_hash: Mapped[str | None] = mapped_column(String(255))
    claim_issued_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    claim_expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    claim_attempts: Mapped[int] = mapped_column(Integer, default=0)
    claim_locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    claimed_by: Mapped[UUID | None] = mapped_column(Uuid, ForeignKey("users.id", ondelete="RESTRICT"))
    claimed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
