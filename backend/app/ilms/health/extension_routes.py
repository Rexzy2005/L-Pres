"""Scoped farmer support, assisted intake and reusable extension resources."""
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import and_, func, or_, select
from sqlalchemy.orm import Session, aliased

from app.database.session import get_db
from app.ilms.access import DISTRICTS, Actor, get_actor, require, require_permission
from app.ilms.health.models import (
    ExtensionActivity, ExtensionAssignment, ExtensionResource, HealthCase, IllnessReport, SupportRequest, VeterinaryEntry,
)
from app.ilms.health.schemas import (
    ActivityAction, AssignExtension, CreateActivity, CreateSupport, ResourceCreate, ResourceReview, SupportAction,
)
from app.ilms.health.service import (
    active_extension_assignment, active_profile, assigned_extension, case_for_actor, changes, district_scope,
    event, now, outbox_notice, problem, support_for_actor, support_scope, sync_support_conversation,
)
from app.ilms.health.submissions import submission
from app.ilms.identity_models import Profile
from app.ilms.records_models import IlmsFarm, IlmsFarmAssignment
from app.models.user import User
from app.shared.enums import AccountStatus

router = APIRouter(prefix="/extension")


def out(entity, fields):
    return {name: getattr(entity, name) for name in fields.split()}


def eligible_farmer(district):
    local_farm = select(IlmsFarm.id).where(
        IlmsFarm.owner_id == Profile.user_id, IlmsFarm.active.is_(True), IlmsFarm.district == district,
    ).exists()
    return and_(Profile.role.in_(("farmer", "crop")), Profile.onboarding_complete.is_(True),
                or_(Profile.district == district, local_farm))


def farmer_in_scope(db, farmer_id, district):
    farmer = db.scalar(select(Profile).join(User, User.id == Profile.user_id).where(
        Profile.user_id == farmer_id, User.status == AccountStatus.ACTIVE, eligible_farmer(district)))
    if farmer is None:
        problem(422, "Select a farmer in the specified local government area")
    return farmer


@router.get("/participants")
def participants(district: str, kind: Literal["farmer", "extension", "health", "vet"],
                 search: str = Query("", max_length=100), limit: int = Query(25, ge=1, le=100),
                 offset: int = Query(0, ge=0, le=20_000), actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    if district not in DISTRICTS:
        problem(422, "Select a supported local government area")
    # Mirror assignment, case reassignment and referral actions, not directory read access.
    if actor.role == "coordinator" and kind in {"farmer", "extension"}:
        require_permission(actor, "manage-extension", district)
    elif actor.role == "health" and kind in {"health", "extension", "vet"}:
        require_permission(actor, "review-health", district)
    elif not (actor.role == "supervisor" and kind == "health" and actor.covers(district)):
        problem(403, "Not authorized to select these participants")

    if kind == "vet":
        key, name = VeterinaryEntry.id, VeterinaryEntry.name
        q = select(key, name).where(VeterinaryEntry.district == district, VeterinaryEntry.status == "approved")
    else:
        key, name = User.id, User.full_name
        scope = eligible_farmer(district) if kind == "farmer" else and_(Profile.role == kind, Profile.district == district)
        q = select(key, name).join(Profile, Profile.user_id == User.id).where(User.status == AccountStatus.ACTIVE, scope)
    if search.strip():
        q = q.where(name.icontains(search.strip(), autoescape=True))
    rows = db.execute(q.order_by(func.lower(name), key).offset(offset).limit(limit + 1)).all()
    return {"items": [{"id": str(uid), "name": label, "district": district} for uid, label in rows[:limit]],
            "has_more": len(rows) > limit}


@router.get("/assignments")
def list_assignments(limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0, le=20_000),
                     search: str = Query("", max_length=100),
                     actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "farmer", "crop", "extension", "coordinator", "supervisor")
    farmer, worker = aliased(User), aliased(User)
    q = (select(ExtensionAssignment, farmer.full_name, worker.full_name)
         .join(farmer, farmer.id == ExtensionAssignment.farmer_id)
         .join(worker, worker.id == ExtensionAssignment.worker_id)
         .where(ExtensionAssignment.ended_at.is_(None)))
    if actor.role in {"farmer", "crop"}:
        q = q.where(ExtensionAssignment.farmer_id == actor.user_id)
    elif actor.role == "extension":
        q = q.where(ExtensionAssignment.worker_id == actor.user_id, district_scope(actor, ExtensionAssignment.district))
    else:
        q = q.where(district_scope(actor, ExtensionAssignment.district, "manage-extension" if actor.role == "coordinator" else None))
    if search.strip():
        q = q.where(farmer.full_name.icontains(search.strip(), autoescape=True))
    rows = db.execute(q.order_by(ExtensionAssignment.created_at.desc(), ExtensionAssignment.id)
                      .offset(offset).limit(limit + 1)).all()
    fields = "id farmer_id worker_id district assigned_by created_at"
    return {"items": [{**out(row, fields), "farmer_name": farmer_name, "worker_name": worker_name}
                      for row, farmer_name, worker_name in rows[:limit]], "has_more": len(rows) > limit}


@router.post("/assignments", status_code=201)
def assign_farmer(payload: AssignExtension, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "coordinator")
    require_permission(actor, "manage-extension", payload.district)
    farmer_in_scope(db, payload.farmer_id, payload.district)
    active_profile(db, payload.worker_id, ["extension"], payload.district)
    db.scalar(select(Profile.user_id).where(Profile.user_id == payload.farmer_id).with_for_update())
    prior = active_extension_assignment(db, payload.farmer_id, payload.district)
    fields = "id farmer_id worker_id district assigned_by created_at"
    if prior and prior.worker_id == payload.worker_id:
        return out(prior, fields)
    if prior:
        prior.ended_at = now()
        db.flush()  # Release the partial uniqueness slot while retaining history.
        event(db, actor, prior, "extension_assignment", "ended")
    assignment = ExtensionAssignment(**payload.model_dump(), assigned_by=actor.user_id)
    db.add(assignment)
    db.flush()
    for farm_id in db.scalars(select(IlmsFarm.id).where(IlmsFarm.owner_id == assignment.farmer_id,
            IlmsFarm.active.is_(True), IlmsFarm.district == assignment.district)):
        mapping = db.get(IlmsFarmAssignment, (farm_id, assignment.worker_id))
        if mapping is None:
            db.add(IlmsFarmAssignment(farm_id=farm_id, user_id=assignment.worker_id,
                                      assigned_by=actor.user_id, active=True))
        else:
            mapping.active = True
            mapping.assigned_by = actor.user_id
        if prior:
            old_mapping = db.get(IlmsFarmAssignment, (farm_id, prior.worker_id))
            if old_mapping:
                old_mapping.active = False
    outbox_notice(db, assignment.worker_id, "extension_assignment", "A farmer was assigned to your extension area.",
                  assignment.id, "assigned")
    outbox_notice(db, assignment.farmer_id, "extension_assignment", "Your extension assignment was updated.",
                  assignment.id, "assigned")
    event(db, actor, assignment, "extension_assignment", "assigned")
    db.commit()
    return out(assignment, fields)


def support_view(row, history=None):
    result = out(row, "id farmer_id worker_id district category description case_id status outcome resolved_at created_at")
    if history is not None:
        result["history"] = [out(i, "id actor_id action note created_at") for i in history]
    return result


@router.get("/requests")
def get_support_requests(limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0, le=20_000),
                         farmer_id: UUID | None = None, district: str | None = Query(None, max_length=100),
                         actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "farmer", "crop", "extension", "coordinator", "supervisor")
    q = select(SupportRequest).where(support_scope(actor)).order_by(SupportRequest.created_at.desc(), SupportRequest.id)
    if farmer_id is not None:
        q = q.where(SupportRequest.farmer_id == farmer_id)
    if district is not None:
        q = q.where(SupportRequest.district == district)
    return {"items": [support_view(i) for i in db.scalars(q.offset(offset).limit(limit))], "offset": offset, "limit": limit}


@router.post("/requests", status_code=201)
def create_support(payload: CreateSupport, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "farmer", "crop")
    values, prior = submission(db, actor, SupportRequest, payload)
    if prior is not None:
        return support_view(support_for_actor(db, actor, prior.id))
    farmer_in_scope(db, actor.user_id, payload.district)
    assignment = active_extension_assignment(db, actor.user_id, payload.district)
    row = SupportRequest(**values, farmer_id=actor.user_id,
                         worker_id=assignment.worker_id if assignment else None,
                         status="assigned" if assignment else "submitted")
    db.add(row)
    db.flush()
    sync_support_conversation(db, row)
    outbox_notice(db, row.worker_id, "support_request", "An extension support request is available.",
                  row.id, "submitted", event_key=f"support:{row.id}:submitted")
    event(db, actor, row, "support_request", "submitted")
    db.commit()
    return support_view(row)


@router.get("/requests/{request_id}")
def get_support(request_id: UUID, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    row = support_for_actor(db, actor, request_id)
    return support_view(row, changes(db, "support_request", row.id))


@router.post("/requests/{request_id}/actions")
def act_support(request_id: UUID, payload: SupportAction, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    row = support_for_actor(db, actor, request_id, lock=True)
    action = payload.action
    old = None
    if row.status == "closed":
        problem(409, "This request is closed")
    if action == "assign":
        require(actor, "coordinator")
        require_permission(actor, "manage-extension", row.district)
        if not payload.worker_id:
            problem(422, "Select an extension worker")
        if row.status == "resolved":
            problem(409, "The request is already resolved")
        active_profile(db, payload.worker_id, ["extension"], row.district)
        old, row.worker_id, row.status = row.worker_id, payload.worker_id, "assigned"
    elif action == "respond":
        if row.farmer_id != actor.user_id or row.status != "awaiting_farmer":
            problem(403, "Only the current recipient may respond to an information request")
        if not payload.note:
            problem(422, "Provide your response")
        row.status = "in_progress"
    elif action == "close":
        if actor.user_id != row.farmer_id and actor.role != "coordinator":
            problem(403, "Only the farmer or coordinator may close a resolved request")
        if row.status != "resolved":
            problem(409, "Resolve the request before closing it")
        row.status = "closed"
    else:
        require(actor, "extension")
        if actor.user_id != row.worker_id:
            problem(403, "Only the assigned officer may update this request")
        allowed = {"start": {"assigned"}, "request_information": {"assigned", "in_progress", "referred"},
                   "refer": {"assigned", "in_progress"}, "resolve": {"in_progress", "referred"}}
        if row.status not in allowed[action]:
            problem(409, "This action is not available at the current stage")
        if action != "start" and not payload.note:
            problem(422, "Provide a reason or response")
        if action == "refer":
            if not payload.case_id:
                problem(422, "Select a linked health case")
            # The assigned officer may link this farmer's existing report to the support
            # request, but does not acquire access to the clinical data or attachments.
            case = db.execute(select(HealthCase.id, HealthCase.officer_id)
                .join(IllnessReport, IllnessReport.id == HealthCase.report_id)
                .where(HealthCase.id == payload.case_id, IllnessReport.farmer_id == row.farmer_id,
                       IllnessReport.district == row.district, HealthCase.status != "resolved")).first()
            if case is None:
                problem(404, "Related active health case not found")
            row.case_id = case.id
            outbox_notice(db, case.officer_id, "health_case", "An extension worker linked a support referral.",
                          case.id, "support_referral")
        row.status = {"start": "in_progress", "request_information": "awaiting_farmer",
                      "refer": "referred", "resolve": "resolved"}[action]
        if action == "resolve":
            row.outcome, row.resolved_at = payload.note, now()
    sync_support_conversation(db, row, old)
    recipient = row.worker_id if action in {"assign", "respond"} else row.farmer_id
    if recipient != actor.user_id:
        outbox_notice(db, recipient, "support_request", "An extension support request was updated.", row.id, action)
    event(db, actor, row, "support_request", action, payload.note)
    db.commit()
    return support_view(row, changes(db, "support_request", row.id))


def activity_scope(actor):
    if actor.role in {"farmer", "crop"}:
        return ExtensionActivity.farmer_id == actor.user_id
    if actor.role == "extension":
        return and_(ExtensionActivity.worker_id == actor.user_id, district_scope(actor, ExtensionActivity.district))
    return district_scope(actor, ExtensionActivity.district, "manage-extension" if actor.role == "coordinator" else None)


ACTIVITY_FIELDS = ("id farmer_id worker_id district support_id case_id kind title note consent_reference due_at "
                   "status outcome completed_at created_at")


@router.get("/activities")
def get_activities(limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0, le=20_000),
                   actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "farmer", "crop", "extension", "coordinator", "supervisor")
    q = select(ExtensionActivity).where(activity_scope(actor)).order_by(ExtensionActivity.created_at.desc(), ExtensionActivity.id)
    return {"items": [out(i, ACTIVITY_FIELDS) for i in db.scalars(q.offset(offset).limit(limit))]}


@router.get("/activities/{activity_id}")
def get_activity(activity_id: UUID, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "farmer", "crop", "extension", "coordinator", "supervisor")
    row = db.scalar(select(ExtensionActivity).where(ExtensionActivity.id == activity_id, activity_scope(actor)))
    if row is None:
        problem(404, "Extension activity not found")
    return {**out(row, ACTIVITY_FIELDS), "history": [out(i, "id actor_id action note created_at")
                                                    for i in changes(db, "extension_activity", row.id)]}


@router.post("/activities", status_code=201)
def create_activity(payload: CreateActivity, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "extension")
    if not assigned_extension(db, actor, payload.farmer_id, payload.district):
        problem(403, "This farmer is not assigned to the current extension officer")
    if payload.support_id:
        request = support_for_actor(db, actor, payload.support_id)
        if request.farmer_id != payload.farmer_id or request.district != payload.district:
            problem(422, "The support request belongs to another farmer or area")
    if payload.case_id:
        _, report = case_for_actor(db, actor, payload.case_id)
        if report.farmer_id != payload.farmer_id or report.district != payload.district:
            problem(422, "The health case belongs to another farmer or area")
    if payload.kind in {"visit", "follow_up"} and payload.due_at <= now():
        problem(422, "Schedule the activity for a future date")
    row = ExtensionActivity(**payload.model_dump(), worker_id=actor.user_id, status="pending")
    if payload.kind == "observation":
        row.status, row.completed_at = "completed", now()
    db.add(row)
    db.flush()
    event(db, actor, row, "extension_activity", "created")
    outbox_notice(db, row.farmer_id, "extension_activity", "An extension activity was recorded.",
                  row.id, "created")
    db.commit()
    return out(row, ACTIVITY_FIELDS)


@router.post("/activities/{activity_id}/actions")
def finish_activity(activity_id: UUID, payload: ActivityAction, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "extension")
    row = db.scalar(select(ExtensionActivity).where(ExtensionActivity.id == activity_id, activity_scope(actor)).with_for_update())
    if row is None or not assigned_extension(db, actor, row.farmer_id, row.district):
        problem(404, "Extension activity not found")
    if row.status != "pending":
        problem(409, "The activity is already closed")
    row.status = "completed" if payload.action == "complete" else "cancelled"
    row.outcome, row.completed_at = payload.outcome, now()
    event(db, actor, row, "extension_activity", row.status, payload.outcome)
    outbox_notice(db, row.farmer_id, "extension_activity", "An extension activity was updated.", row.id, row.status)
    db.commit()
    return out(row, ACTIVITY_FIELDS)


RESOURCE_FIELDS = "id district kind title description source_reference scheduled_at status created_at"


@router.get("/resources")
def list_resources(limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0, le=20_000),
                   actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "farmer", "crop", "extension", "coordinator", "supervisor")
    q = select(ExtensionResource).where(district_scope(actor, ExtensionResource.district))
    if actor.role in {"farmer", "crop", "extension"}:
        q = q.where(or_(ExtensionResource.status == "approved", ExtensionResource.owner_id == actor.user_id))
    return {"items": [out(i, RESOURCE_FIELDS) for i in db.scalars(q.order_by(ExtensionResource.created_at.desc(),
                                                               ExtensionResource.id).offset(offset).limit(limit))]}


@router.post("/resources", status_code=201)
def create_resource(payload: ResourceCreate, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "extension", "coordinator")
    if not actor.covers(payload.district):
        problem(403, "Choose an authorized local government area")
    if payload.scheduled_at and payload.scheduled_at <= now():
        problem(422, "Schedule the resource for a future date")
    resource = ExtensionResource(**payload.model_dump(), owner_id=actor.user_id, status="pending")
    db.add(resource)
    db.flush()
    event(db, actor, resource, "extension_resource", "submitted")
    db.commit()
    return out(resource, RESOURCE_FIELDS)


@router.post("/resources/{resource_id}/review")
def review_resource(resource_id: UUID, payload: ResourceReview, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "coordinator", "supervisor")
    resource = db.scalar(select(ExtensionResource).where(ExtensionResource.id == resource_id,
             district_scope(actor, ExtensionResource.district)).with_for_update())
    if resource is None:
        problem(404, "Extension resource not found")
    if resource.owner_id == actor.user_id:
        problem(403, "An independent officer must verify the source")
    if resource.status != ("pending" if payload.decision == "approved" else "approved"):
        problem(409, "This resource is not in the required review status")
    if payload.decision == "approved" and resource.scheduled_at and resource.scheduled_at <= now():
        problem(409, "This workshop schedule has already passed")
    resource.status, resource.reviewed_by = payload.decision, actor.user_id
    event(db, actor, resource, "extension_resource", payload.decision, payload.reason)
    db.commit()
    return out(resource, RESOURCE_FIELDS)
