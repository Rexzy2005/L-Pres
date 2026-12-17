"""Cross-domain inventory helpers. Never expose incident notes or coordinates."""
from datetime import datetime, timezone
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.ilms.gps_models import SecurityIncident, TrackerAssociation

UNRESOLVED = ("reported", "under_review", "follow_up", "closed_unresolved", "confirmed_theft")


def blocks_sale(db: Session, animal_id: UUID) -> bool:
    return db.scalar(
        select(SecurityIncident.id)
        .where(SecurityIncident.animal_id == animal_id, SecurityIncident.status.in_(UNRESOLVED))
        .limit(1)
    ) is not None


def close_animal_pairing(db: Session, animal_id: UUID, at: datetime | None = None) -> None:
    db.execute(
        update(TrackerAssociation)
        .where(TrackerAssociation.animal_id == animal_id, TrackerAssociation.ended_at.is_(None))
        .values(ended_at=at or datetime.now(timezone.utc))
    )
