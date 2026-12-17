"""Official local advisories; audience targeting is independent of illness reports."""
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.ilms.pitch_boundary import PITCH_ACCOUNTS
from app.ilms.access import Actor, get_actor, require, require_permission
from app.ilms.health.models import AdvisoryReceipt, DiseaseAdvisory
from app.ilms.health.schemas import CorrectAdvisory, CreateAdvisory, Reason
from app.ilms.health.service import (
    advisory_status, deliver_advisory, district_scope, event, now, outbox_notice, problem,
    validate_advisory_species,
)

router = APIRouter(prefix="/advisories")


def view(advisory, receipt=None):
    result = {key: getattr(advisory, key) for key in ("id", "title", "source_name", "source_reference", "district",
              "locality", "species", "audience", "severity", "guidance", "expires_at", "supersedes_id", "published_at",
              "published_by", "created_at", "change_reason")}
    result["status"] = advisory_status(advisory)
    if receipt:
        result["in_app"] = {"available_at": receipt.available_at, "viewed_at": receipt.viewed_at,
                            "acknowledged_at": receipt.acknowledged_at, "eligibility_basis": receipt.eligibility_basis}
    return result


def staff_advisory(db, actor, advisory_id, *, lock=False):
    require(actor, "health", "supervisor")
    q = select(DiseaseAdvisory).where(DiseaseAdvisory.id == advisory_id,
                                    district_scope(actor, DiseaseAdvisory.district))
    a = db.scalar(q.with_for_update() if lock else q)
    if a is None:
        problem(404, "Advisory not found")
    return a


def farmer_advisory(db, actor, advisory_id, *, lock=False):
    q = (select(DiseaseAdvisory, AdvisoryReceipt)
         .join(AdvisoryReceipt, AdvisoryReceipt.advisory_id == DiseaseAdvisory.id)
         .where(DiseaseAdvisory.id == advisory_id, AdvisoryReceipt.recipient_id == actor.user_id))
    row = db.execute(q.with_for_update(of=AdvisoryReceipt) if lock else q).first()
    if row is None:
        problem(404, "Advisory not found")
    return row


@router.get("")
def list_advisories(limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0, le=20_000),
                    include_history: bool = False, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "farmer", "crop", "health", "supervisor")
    if actor.role in {"farmer", "crop"}:
        q = select(DiseaseAdvisory, AdvisoryReceipt).join(AdvisoryReceipt,
            AdvisoryReceipt.advisory_id == DiseaseAdvisory.id).where(AdvisoryReceipt.recipient_id == actor.user_id)
        if not include_history:
            q = q.where(DiseaseAdvisory.status == "published", DiseaseAdvisory.expires_at > now())
        rows = db.execute(q.order_by(AdvisoryReceipt.available_at.desc(), AdvisoryReceipt.advisory_id)
                          .offset(offset).limit(limit))
        return {"items": [view(a, receipt) for a, receipt in rows], "offset": offset, "limit": limit}
    q = select(DiseaseAdvisory).where(district_scope(actor, DiseaseAdvisory.district))
    return {"items": [view(a) for a in db.scalars(q.order_by(DiseaseAdvisory.created_at.desc(), DiseaseAdvisory.id)
                                                  .offset(offset).limit(limit))], "offset": offset, "limit": limit}


@router.get("/{advisory_id}")
def get_advisory(advisory_id: UUID, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    if actor.role in {"farmer", "crop"}:
        a, receipt = farmer_advisory(db, actor, advisory_id)
        return view(a, receipt)
    return view(staff_advisory(db, actor, advisory_id))


@router.post("", status_code=201)
def create_advisory(payload: CreateAdvisory, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "health")
    require_permission(actor, "review-health", payload.district)
    if payload.expires_at <= now():
        problem(422, "Advisory expiry must be in the future")
    validate_advisory_species(db, payload.species)
    a = DiseaseAdvisory(**payload.model_dump(), drafted_by=actor.user_id, status="draft")
    db.add(a)
    db.flush()
    event(db, actor, a, "advisory", "drafted")
    db.commit()
    return view(a)


@router.post("/{advisory_id}/correct", status_code=201)
def correct_advisory(advisory_id: UUID, payload: CorrectAdvisory,
                    actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "health")
    old = staff_advisory(db, actor, advisory_id, lock=True)
    require_permission(actor, "review-health", old.district)
    if advisory_status(old) != "published":
        problem(409, "Only an active official advisory can be corrected")
    if payload.district != old.district:
        problem(422, "A correction must retain the original jurisdiction")
    if payload.expires_at <= now():
        problem(422, "Advisory expiry must be in the future")
    validate_advisory_species(db, payload.species)
    a = DiseaseAdvisory(**payload.model_dump(exclude={"reason"}), drafted_by=actor.user_id, status="draft",
                       supersedes_id=old.id, change_reason=payload.reason)
    db.add(a)
    db.flush()
    event(db, actor, a, "advisory", "correction_drafted", payload.reason)
    db.commit()
    return view(a)


@router.post("/{advisory_id}/approve")
def approve_advisory(advisory_id: UUID, payload: Reason, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "supervisor")
    a = staff_advisory(db, actor, advisory_id, lock=True)
    require_permission(actor, "publish-advisories", a.district)
    if a.drafted_by == actor.user_id:
        problem(403, "An advisory requires independent approval")
    if a.status != "draft" or a.expires_at <= now():
        problem(409, "Only a current draft can be approved")
    a.status, a.approved_by = "approved", actor.user_id
    event(db, actor, a, "advisory", "approved", payload.reason)
    db.commit()
    return view(a)


@router.post("/{advisory_id}/publish")
def publish_advisory(advisory_id: UUID, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "supervisor")
    if actor.user_id in PITCH_ACCOUNTS:
        problem(403, "Broadcast delivery is unavailable for this account.")
    a = staff_advisory(db, actor, advisory_id, lock=True)
    require_permission(actor, "publish-advisories", a.district)
    if a.status == "published":
        return view(a)  # Duplicate submissions do not generate another audience or outbox.
    if a.status != "approved" or a.approved_by is None or a.expires_at <= now():
        problem(409, "An independent approval and a valid publication window are required")
    if a.supersedes_id:
        old = staff_advisory(db, actor, a.supersedes_id, lock=True)
        if advisory_status(old) != "published":
            problem(409, "The original advisory was already superseded, withdrawn or expired")
        old.status = "superseded"
        event(db, actor, old, "advisory", "superseded")
        # Everyone who saw the previous notice can see that it is no longer current.
        for recipient in db.scalars(select(AdvisoryReceipt.recipient_id)
                                    .where(AdvisoryReceipt.advisory_id == old.id)):
            outbox_notice(db, recipient, "disease_advisory", "An earlier official advisory was superseded.",
                          old.id, "superseded", "advisory", event_key=f"advisory:{old.id}:superseded")
    a.status, a.published_by, a.published_at = "published", actor.user_id, now()
    deliver_advisory(db, a)
    event(db, actor, a, "advisory", "published")
    db.commit()
    return view(a)


@router.post("/{advisory_id}/withdraw")
def withdraw_advisory(advisory_id: UUID, payload: Reason, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "supervisor")
    a = staff_advisory(db, actor, advisory_id, lock=True)
    require_permission(actor, "publish-advisories", a.district)
    if a.status != "published":
        problem(409, "Only a published advisory can be withdrawn")
    a.status, a.change_reason = "withdrawn", payload.reason
    event(db, actor, a, "advisory", "withdrawn", payload.reason)
    for recipient in db.scalars(select(AdvisoryReceipt.recipient_id).where(AdvisoryReceipt.advisory_id == a.id)):
        outbox_notice(db, recipient, "disease_advisory", "An official livestock advisory was withdrawn.",
                      a.id, "withdrawn", "advisory", event_key=f"advisory:{a.id}:withdrawn")
    db.commit()
    return view(a)


def mark_receipt(db, actor, advisory_id, *, acknowledged=False):
    require(actor, "farmer", "crop")
    a, receipt = farmer_advisory(db, actor, advisory_id, lock=True)
    if acknowledged and advisory_status(a) != "published":
        problem(409, "Only a current advisory can be acknowledged")
    if receipt.viewed_at is None:
        receipt.viewed_at = now()
    if acknowledged and receipt.acknowledged_at is None:
        receipt.acknowledged_at = now()
    db.commit()
    return view(a, receipt)


@router.post("/{advisory_id}/viewed")
def view_advisory(advisory_id: UUID, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    return mark_receipt(db, actor, advisory_id)


@router.post("/{advisory_id}/acknowledge")
def acknowledge_advisory(advisory_id: UUID, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    return mark_receipt(db, actor, advisory_id, acknowledged=True)


@router.get("/{advisory_id}/delivery")
def delivery_stats(advisory_id: UUID, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "health", "supervisor")
    a = staff_advisory(db, actor, advisory_id)
    scoped = db.execute(select(func.count(), func.count(AdvisoryReceipt.viewed_at),
                              func.count(AdvisoryReceipt.acknowledged_at))
                        .select_from(AdvisoryReceipt).where(AdvisoryReceipt.advisory_id == a.id)).one()
    rows = db.execute(text("""
        SELECT o.channel, o.status, count(*) AS total
        FROM ilms_delivery_outbox o JOIN ilms_notifications n ON o.notification_id=n.id
        WHERE n.resource_type='advisory' AND n.resource_id=:id AND n.event_key=:published
        GROUP BY o.channel,o.status ORDER BY o.channel,o.status
    """), {"id": a.id, "published": f"advisory:{a.id}:published"}).mappings().all()
    return {"in_app": {"available": scoped[0], "viewed": scoped[1], "acknowledged": scoped[2]},
            "external": [dict(r) for r in rows]}
