"""Authorization, transaction helpers and explicit institutional workflow services."""
from datetime import datetime, timezone
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import and_, false, func, select, true
from sqlalchemy.orm import Session

from app.ilms.access import Actor, audit
from app.ilms.comms.messaging import grant_conversation, revoke_conversation_member
from app.ilms.comms.notifications import notify
from app.ilms.health.models import (
    AdvisoryReceipt, ExtensionAssignment, HealthCase, IllnessReport, SupportRequest, WorkflowEvent,
)
from app.ilms.identity_models import Profile
from app.ilms.records_models import IlmsAnimal, IlmsFarm, IlmsSpecies
from app.models.user import User
from app.shared.enums import AccountStatus


def now():
    return datetime.now(timezone.utc)


def problem(status, detail):
    raise HTTPException(status, detail)


def district_scope(actor: Actor, column, permission=None):
    districts = set(actor.districts) | ({actor.district} if actor.district else set())
    if permission:
        districts = {d for d in districts if actor.can(permission, d)}
        districts |= {d for p, d in actor.scoped_grants if p == permission}
    if actor.role == "admin" and "global-scope" in actor.permissions and (not permission or actor.can(permission)):
        return true()
    return column.in_(districts) if districts else false()


def active_profile(db: Session, user_id: UUID, roles, district: str | None = None):
    q = (select(Profile).join(User, User.id == Profile.user_id)
         .where(Profile.user_id == user_id, Profile.role.in_(roles), User.status == AccountStatus.ACTIVE))
    if district is not None:
        q = q.where(Profile.district == district)
    profile = db.scalar(q)
    if not profile:
        problem(422, "Select an active account with the appropriate local assignment")
    return profile


def event(db: Session, actor: Actor, obj, resource_type, action, note=None):
    db.add(WorkflowEvent(actor_id=actor.user_id, resource_type=resource_type, resource_id=obj.id,
                         action=action, note=note))
    audit(db, actor, action, resource_type, obj.id)


def changes(db: Session, resource_type: str, resource_id: UUID):
    return db.scalars(select(WorkflowEvent).where(WorkflowEvent.resource_type == resource_type,
        WorkflowEvent.resource_id == resource_id).order_by(WorkflowEvent.created_at, WorkflowEvent.id)).all()


def outbox_notice(db, user_id, kind, title, obj_id, action, context_type=None, *, event_key=None):
    if user_id is not None:
        return notify(db, user_id, kind, title, resource_type=context_type or kind,
                      resource_id=obj_id, event_key=event_key)


def health_scope(actor):
    if actor.role == "farmer":
        return IllnessReport.farmer_id == actor.user_id
    if actor.role == "extension":
        return and_(HealthCase.extension_id == actor.user_id, district_scope(actor, IllnessReport.district))
    if actor.role in {"health", "supervisor"}:
        return district_scope(actor, IllnessReport.district, "review-health" if actor.role == "health" else None)
    return false()


def case_for_actor(db: Session, actor, case_id, *, lock=False):
    query = (select(HealthCase, IllnessReport).join(IllnessReport, IllnessReport.id == HealthCase.report_id)
             .where(HealthCase.id == case_id, health_scope(actor)))
    if lock:
        query = query.with_for_update(of=HealthCase)
    row = db.execute(query).first()
    if not row:
        problem(404, "Health case not found")
    return row[0], row[1]


def health_case_participants(db: Session, actor, reference):
    case, report = case_for_actor(db, actor, reference)
    return tuple(dict.fromkeys(i for i in (report.farmer_id, case.officer_id, case.extension_id) if i is not None))


def active_extension_assignment(db, farmer, district):
    return db.scalar(select(ExtensionAssignment).where(ExtensionAssignment.farmer_id == farmer,
        ExtensionAssignment.district == district, ExtensionAssignment.ended_at.is_(None)))


def assigned_extension(db, actor, farmer, district):
    if actor.role != "extension" or not actor.covers(district):
        return False
    assignment = active_extension_assignment(db, farmer, district)
    return assignment is not None and assignment.worker_id == actor.user_id


def support_scope(actor):
    if actor.role in {"farmer", "crop"}:
        return SupportRequest.farmer_id == actor.user_id
    if actor.role == "extension":
        return and_(SupportRequest.worker_id == actor.user_id, district_scope(actor, SupportRequest.district))
    if actor.role in {"coordinator", "supervisor"}:
        return district_scope(actor, SupportRequest.district, "manage-extension" if actor.role == "coordinator" else None)
    return false()


def support_for_actor(db, actor, request_id, *, lock=False):
    query = select(SupportRequest).where(SupportRequest.id == request_id, support_scope(actor))
    row = db.scalar(query.with_for_update() if lock else query)
    if row is None:
        problem(404, "Support request not found")
    return row


def support_participants(db: Session, actor, reference):
    support = support_for_actor(db, actor, reference)
    return tuple(dict.fromkeys(i for i in (support.farmer_id, support.worker_id) if i is not None))


def sync_case_conversation(db, case, report, old_participant=None):
    ids = list(dict.fromkeys(i for i in (report.farmer_id, case.officer_id, case.extension_id) if i is not None))
    if old_participant and old_participant not in ids:
        revoke_conversation_member(db, "health_case", case.id, old_participant)
    active = set(db.scalars(select(User.id).where(User.id.in_(ids), User.status == AccountStatus.ACTIVE)))
    ids = [uid for uid in ids if uid in active]
    if len(ids) > 1:
        grant_conversation(db, "health_case", case.id, ids, title="Animal health case")


def sync_support_conversation(db, support, old_participant=None):
    if old_participant and old_participant != support.worker_id:
        revoke_conversation_member(db, "support_request", support.id, old_participant)
    if support.worker_id is not None:
        participants = [support.farmer_id, support.worker_id]
        active = set(db.scalars(select(User.id).where(User.id.in_(participants), User.status == AccountStatus.ACTIVE)))
        if all(uid in active for uid in participants):
            grant_conversation(db, "support_request", support.id, participants, title="Extension support request")


def advisory_status(advisory):
    if advisory.status == "published" and advisory.expires_at <= now():
        return "expired"
    return advisory.status


def eligible_advisory_recipients(db, advisory):
    """Snapshot recipients from locality/species rules, never from illness reports."""
    roles = ["farmer"] if advisory.audience == "livestock_farmers" else ["farmer", "crop"]
    farms = (select(IlmsFarm, Profile).join(Profile, Profile.user_id == IlmsFarm.owner_id)
             .join(User, User.id == Profile.user_id)
             .where(IlmsFarm.active.is_(True), IlmsFarm.district == advisory.district,
                    Profile.role.in_(roles), User.status == AccountStatus.ACTIVE))
    if advisory.audience == "livestock_farmers":
        farms = farms.where(IlmsFarm.farm_type == "livestock")
    if advisory.locality:
        farms = farms.where(func.lower(func.trim(IlmsFarm.community)) == advisory.locality.lower())
    animals_by_farm = {}
    if advisory.species:
        matching_farms = farms.with_only_columns(IlmsFarm.id)
        for farm_id, species in db.execute(select(IlmsAnimal.farm_id, IlmsAnimal.species).where(
            IlmsAnimal.farm_id.in_(matching_farms), IlmsAnimal.status == "active",
            IlmsAnimal.species.in_(advisory.species)
        )):
            animals_by_farm.setdefault(farm_id, set()).add(species)
    beneficiaries = {}
    for farm, _ in db.execute(farms):
        if not advisory.species:
            beneficiaries[farm.owner_id] = "locality"
            continue
        preference_values = (farm.preferences or {}).get("species", [])
        preferences = preference_values if isinstance(preference_values, list) else []
        if animals_by_farm.get(farm.id):
            beneficiaries[farm.owner_id] = "registered_livestock"
        elif farm.owner_id not in beneficiaries and any(isinstance(x, str) and x in advisory.species for x in preferences):
            beneficiaries[farm.owner_id] = "species_preference"
    # Verified in-app profile locality and registered species preferences can
    # cover farmers even before the first farm or health report is recorded.
    profiles = select(Profile).join(User, User.id == Profile.user_id).where(
        Profile.role.in_(roles), Profile.district == advisory.district, User.status == AccountStatus.ACTIVE,
        Profile.onboarding_complete.is_(True))
    if advisory.locality:
        profiles = profiles.where(func.lower(func.trim(Profile.community)) == advisory.locality.lower())
    for profile in db.scalars(profiles):
        if advisory.species and not any(
            isinstance(code, str) and code.strip().lower() in advisory.species for code in (profile.species or [])
        ):
            continue
        beneficiaries.setdefault(profile.user_id, "species_preference" if advisory.species else "district_profile")
    return beneficiaries


def validate_advisory_species(db, species):
    if species:
        known = set(db.scalars(select(IlmsSpecies.code).where(IlmsSpecies.code.in_(species), IlmsSpecies.active.is_(True))))
        if known != set(species):
            problem(422, "Select supported livestock species")


def deliver_advisory(db, advisory):
    for uid, basis in eligible_advisory_recipients(db, advisory).items():
        db.add(AdvisoryReceipt(advisory_id=advisory.id, recipient_id=uid,
                              eligibility_basis=basis, available_at=advisory.published_at))
        outbox_notice(db, uid, "disease_advisory", "A new official livestock health advisory is available.",
                      advisory.id, "published", "advisory", event_key=f"advisory:{advisory.id}:published")
