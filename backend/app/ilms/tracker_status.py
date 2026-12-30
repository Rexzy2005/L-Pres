"""Bounded aggregate, without coordinates or device identifiers in the result."""
from sqlalchemy import and_, func, select, true
from sqlalchemy.orm import Session

from app.ilms.gps_models import TrackerAssociation, TrackerDevice, TrackerEvent


def position_counts(db: Session, *, farms=None) -> dict[str, int]:
    """Compare each active device's current pairing to its own stale threshold.

    Use the latest-position index for one row per current association. No age
    threshold is invented for a device which has not been configured with one.
    A recent recorded position is not a live signal or a connectivity check.
    """
    device, pair, event = TrackerDevice, TrackerAssociation, TrackerEvent
    position = (select(event.observed_at).where(event.device_id == device.id,
                event.association_id == pair.id, event.kind == "position")
                .order_by(event.observed_at.desc(), event.id.desc()).limit(1)
                .correlate(device, pair).lateral())
    age = func.extract("epoch", func.now() - position.c.observed_at)
    classified = and_(device.status == "active", device.stale_after_seconds > 0,
                      position.c.observed_at.is_not(None))
    query = (select(func.count().label("total"),
                    func.count().filter(and_(classified, age <= device.stale_after_seconds)).label("recent"),
                    func.count().filter(and_(classified, age > device.stale_after_seconds)).label("stale"))
             .select_from(device).outerjoin(pair, and_(pair.device_id == device.id,
                     pair.farm_id == device.farm_id, pair.ended_at.is_(None)))
             .outerjoin(position, true()))
    if farms is not None:
        query = query.where(device.farm_id.in_(farms))
    total, recent, stale = db.execute(query).one()
    return {"total": total, "recent": recent, "stale": stale, "unclassified": total - recent - stale}
