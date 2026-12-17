"""Server-only boundaries for temporary pitch identities (never shown in UI)."""
from uuid import UUID, uuid5

from sqlalchemy import select, text

from app.ilms.identity_models import Profile

_NAMESPACE = UUID("f1813a49-ed2f-4b3f-80a4-947d61897aac")
_ROLES = ("farmer", "crop", "partner", "extension", "health", "supervisor",
          "value", "coordinator", "security")
PITCH_ACCOUNTS = frozenset(uuid5(_NAMESPACE, "user/" + role) for role in _ROLES)
PITCH_DISTRICT = "Jos South"


def lock_pitch_district(db, district):
    if district == PITCH_DISTRICT and db.get_bind().dialect.name == "postgresql":
        db.execute(text("SELECT pg_advisory_xact_lock(1761480917)"))


def reservation_conflict(db, account_id, district):
    if account_id not in PITCH_ACCOUNTS:
        return False
    if district != PITCH_DISTRICT:
        return True
    lock_pitch_district(db, district)
    return db.scalar(select(Profile.user_id).where(
        Profile.district == district, Profile.role != "admin",
        Profile.user_id.not_in(PITCH_ACCOUNTS),
    ).limit(1)) is not None
