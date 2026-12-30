"""Farmer illness reports, authorized case handling, credential verification."""
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.ilms.access import Actor, audit, get_actor, require, require_permission
from app.ilms.comms.storage import validate_files
from app.ilms.health.models import HealthCase, HealthRiskRule, IllnessReport, VeterinaryEntry
from app.ilms.health.schemas import Attachments, CaseAction, CreateReport, RiskRule, VetReview, VetSubmission
from app.ilms.health.service import (
    active_profile, case_for_actor, changes, district_scope, event, health_scope, now, outbox_notice, problem,
    sync_case_conversation,
)
from app.ilms.health.submissions import submission
from app.ilms.identity_models import Profile
from app.ilms.records_access import animal_for_actor
from app.ilms.records_models import IlmsAnimal, IlmsFarm
from app.models.user import User
from app.shared.enums import AccountStatus

router = APIRouter()


def case_view(case, report, actor, history=None):
    participant = actor.user_id in {report.farmer_id, case.officer_id, case.extension_id}
    return {
        "id": case.id, "report_id": report.id, "farmer_id": report.farmer_id, "farm_id": report.farm_id,
        "animal_id": report.animal_id, "district": report.district, "locality": report.locality,
        "symptoms": report.symptoms, "affected_count": report.affected_count, "mortality_count": report.mortality_count,
        "onset_at": report.onset_at, "urgency": report.urgency, "description": report.description,
        "risk_flags": report.risk_flags, "attachment_ids": report.attachment_ids if participant else [],
        "status": case.status, "clinical_status": case.clinical_status, "verified_by": case.verified_by,
        "officer_id": case.officer_id, "extension_id": case.extension_id,
        "observation": case.observation, "outcome": case.outcome, "resolved_at": case.resolved_at,
        "created_at": report.created_at,
        **({"history": [{"id": i.id, "action": i.action, "actor_id": i.actor_id, "note": i.note,
                         "created_at": i.created_at} for i in history]} if history is not None else {}),
    }


@router.post("/health/reports", status_code=201)
def submit_illness(payload: CreateReport, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "farmer")
    values, prior = submission(db, actor, IllnessReport, payload)
    if prior is not None:
        case_id = db.scalar(select(HealthCase.id).where(HealthCase.report_id == prior.id))
        case, report = case_for_actor(db, actor, case_id)
        return case_view(case, report, actor)
    animal = animal_for_actor(db, actor, payload.animal_id)
    farm = db.get(IlmsFarm, animal.farm_id)
    if farm is None or not farm.active or farm.owner_id != actor.user_id or farm.farm_type != "livestock":
        problem(404, "Livestock farm not found")
    if animal.status != "active":
        problem(409, "Only livestock currently in the registry can be included")
    if payload.onset_at > now():
        problem(422, "The symptom onset may not be in the future")
    maximum = 1
    if animal.kind == "group":
        maximum = animal.unidentified_count + db.scalar(select(func.count()).select_from(IlmsAnimal).where(
            IlmsAnimal.group_id == animal.id, IlmsAnimal.farm_id == farm.id, IlmsAnimal.status == "active"))
    if payload.affected_count > maximum:
        problem(422, "Affected count exceeds the currently registered livestock")
    flags = []
    rule = db.get(HealthRiskRule, farm.district)
    if payload.urgency in {"urgent", "critical"}:
        flags.append({"code": "reporter_priority", "source": "reporter_selected", "observed": payload.urgency})
    if rule:
        for code, observed, threshold in (
            ("affected_count", payload.affected_count, rule.affected_threshold),
            ("reported_mortality", payload.mortality_count, rule.mortality_threshold),
        ):
            if observed >= threshold:
                flags.append({"code": code, "source": "district_review_rule", "observed": observed,
                              "threshold": threshold})
    report = IllnessReport(**values, farmer_id=actor.user_id, farm_id=farm.id, district=farm.district,
                           locality=farm.community, risk_flags=flags, attachment_ids=[])
    db.add(report)
    db.flush()
    case = HealthCase(report_id=report.id, status="submitted", clinical_status="not_evaluated")
    db.add(case)
    db.flush()
    event(db, actor, case, "health_case", "submitted")
    officers = db.scalars(select(Profile.user_id).join(User, User.id == Profile.user_id).where(
        Profile.role == "health", Profile.district == farm.district, User.status == AccountStatus.ACTIVE))
    for user_id in officers:
        outbox_notice(db, user_id, "health_case", "An animal health report is awaiting review.",
                      case.id, "submitted", event_key=f"case:{case.id}:submitted")
    db.commit()
    return case_view(case, report, actor)


@router.get("/health/reports")
@router.get("/health/cases")
def list_cases(limit: int = Query(50, ge=1, le=100), offset: int = Query(0, ge=0, le=20_000),
               farmer_id: UUID | None = None, district: str | None = Query(None, max_length=100),
               actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "farmer", "extension", "health", "supervisor")
    query = (select(HealthCase, IllnessReport).join(IllnessReport, IllnessReport.id == HealthCase.report_id)
             .where(health_scope(actor)))
    if farmer_id is not None:
        query = query.where(IllnessReport.farmer_id == farmer_id)
    if district is not None:
        query = query.where(IllnessReport.district == district)
    rows = db.execute(query.order_by(IllnessReport.created_at.desc(), HealthCase.id).offset(offset).limit(limit)).all()
    return {"items": [case_view(c, r, actor) for c, r in rows], "limit": limit, "offset": offset}


@router.get("/health/cases/{case_id}")
def get_case(case_id: UUID, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    case, report = case_for_actor(db, actor, case_id)
    return case_view(case, report, actor, changes(db, "health_case", case.id))


@router.put("/health/cases/{case_id}/attachments")
def attach(case_id: UUID, payload: Attachments, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    case, report = case_for_actor(db, actor, case_id, lock=True)
    if actor.user_id != report.farmer_id:
        problem(403, "Only the reporting farmer can add supporting files")
    if case.status == "resolved":
        problem(409, "This case is closed")
    ids = list(dict.fromkeys(payload.attachment_ids))
    validate_files(db, actor.user_id, "health_case", case_id, ids)
    report.attachment_ids = [str(i) for i in ids]
    event(db, actor, case, "health_case", "attachments_updated")
    db.commit()
    return case_view(case, report, actor)


@router.post("/health/cases/{case_id}/actions")
def case_action(case_id: UUID, payload: CaseAction, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    case, report = case_for_actor(db, actor, case_id, lock=True)
    action = payload.action
    if case.status == "resolved":
        problem(409, "This case is already resolved")
    if action not in {"assign", "review"} and not payload.note:
        problem(422, "Provide a case note or decision reason")
    old = None
    recipients = set()
    if action == "respond":
        if report.farmer_id != actor.user_id or case.status != "awaiting_information":
            problem(403, "A response is allowed only to the current information request")
        case.status = "in_review"
        recipients.add(case.officer_id)
    elif action == "field_observation":
        if actor.role != "extension" or case.extension_id != actor.user_id:
            problem(403, "Only the assigned extension worker may add observations")
        recipients.add(case.officer_id)
    elif action == "assign":
        require(actor, "health", "supervisor")
        if not payload.assignee_id:
            problem(422, "Choose an animal health officer")
        if actor.role == "health" and case.officer_id not in (None, actor.user_id):
            problem(403, "Only the assigned officer or supervisor may reassign this case")
        active_profile(db, payload.assignee_id, ["health"], report.district)
        old, case.officer_id = case.officer_id, payload.assignee_id
        if case.status == "submitted":
            case.status = "in_review"
        recipients.add(case.officer_id)
    else:
        require(actor, "health")
        if case.officer_id is None and action == "review":
            case.officer_id = actor.user_id
        if case.officer_id != actor.user_id:
            problem(403, "This action requires assignment to the authorized health officer")
        if action == "review":
            if case.status != "submitted":
                problem(409, "This case is already in progress")
            case.status = "in_review"
        elif action == "request_information":
            case.status = "awaiting_information"
        elif action == "assess":
            case.observation = payload.note
            if case.clinical_status != "professionally_verified":
                case.clinical_status = "suspected"
        elif action == "verify":
            credential = db.scalar(select(VeterinaryEntry.id).where(
                VeterinaryEntry.user_id == actor.user_id, VeterinaryEntry.district == report.district,
                VeterinaryEntry.status == "approved").limit(1))
            if not credential:
                problem(403, "A verified veterinary credential is required")
            case.clinical_status, case.verified_by, case.observation = "professionally_verified", actor.user_id, payload.note
        elif action == "refer":
            if payload.assignee_id:
                active_profile(db, payload.assignee_id, ["extension"], report.district)
                old, case.extension_id = case.extension_id, payload.assignee_id
                recipients.add(case.extension_id)
            if payload.referral_id:
                vet = db.get(VeterinaryEntry, payload.referral_id)
                if vet is None or vet.district != report.district or vet.status != "approved":
                    problem(422, "Select a verified veterinary directory entry")
                # A directory referral is recorded; no third party is contacted automatically.
            if not payload.assignee_id and not payload.referral_id:
                problem(422, "Select a worker or an approved veterinary referral")
            case.status = "referred"
        elif action == "resolve":
            case.status, case.outcome, case.resolved_at = "resolved", payload.note, now()
        recipients.add(report.farmer_id)
    sync_case_conversation(db, case, report, old)
    note = payload.note
    if action == "refer" and payload.referral_id:
        note = f"{note}\nDirectory reference: {payload.referral_id}"
    event(db, actor, case, "health_case", action, note)
    for recipient in recipients - {actor.user_id, None}:
        outbox_notice(db, recipient, "health_case", "An animal health case was updated.", case.id, action)
    db.commit()
    return case_view(case, report, actor, changes(db, "health_case", case.id))


@router.put("/health/risk-rules/{district}")
def set_risk_rules(district: str, payload: RiskRule, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "health")
    require_permission(actor, "review-health", district)
    rule = db.get(HealthRiskRule, district, with_for_update=True)
    if rule is None:
        rule = HealthRiskRule(district=district)
        db.add(rule)
    rule.affected_threshold, rule.mortality_threshold, rule.reviewed_by = (
        payload.affected_threshold, payload.mortality_threshold, actor.user_id)
    audit(db, actor, "update", "health_risk_rule", district)
    db.commit()
    return {"district": district, **payload.model_dump()}


def vet_view(vet, actor):
    data = {k: getattr(vet, k) for k in ("id", "district", "name", "practice", "public_contact", "status", "created_at")}
    if actor.role in {"health", "supervisor"}:
        data.update({"user_id": vet.user_id, "credential_reference": vet.credential_reference,
                     "review_note": vet.review_note})
    return data


@router.get("/health/veterinary-directory")
def directory(district: str | None = None, limit: int = Query(50, ge=1, le=100),
              offset: int = Query(0, ge=0, le=20_000), actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "farmer", "crop", "extension", "health", "supervisor")
    q = select(VeterinaryEntry).where(district_scope(actor, VeterinaryEntry.district))
    if actor.role not in {"health", "supervisor"}:
        q = q.where(VeterinaryEntry.status == "approved")
    if district:
        q = q.where(VeterinaryEntry.district == district)
    return {"items": [vet_view(i, actor) for i in db.scalars(q.order_by(VeterinaryEntry.name, VeterinaryEntry.id)
                                                             .offset(offset).limit(limit))]}


@router.post("/health/veterinary-directory", status_code=201)
def submit_vet(payload: VetSubmission, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "health")
    require_permission(actor, "review-health", payload.district)
    if payload.user_id:
        active_profile(db, payload.user_id, ["health"], payload.district)
    vet = VeterinaryEntry(**payload.model_dump(), status="pending", submitted_by=actor.user_id)
    db.add(vet)
    db.flush()
    event(db, actor, vet, "veterinary_directory", "submitted")
    db.commit()
    return vet_view(vet, actor)


@router.post("/health/veterinary-directory/{vet_id}/review")
def review_vet(vet_id: UUID, payload: VetReview, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor, "supervisor")
    vet = db.scalar(select(VeterinaryEntry).where(VeterinaryEntry.id == vet_id,
          district_scope(actor, VeterinaryEntry.district)).with_for_update())
    if vet is None:
        problem(404, "Directory entry not found")
    if vet.submitted_by == actor.user_id or vet.user_id == actor.user_id:
        problem(403, "Credential review needs an independent supervisor")
    if payload.decision == "revoked" and vet.status != "approved" or payload.decision != "revoked" and vet.status != "pending":
        problem(409, "This credential is not in the required status")
    if payload.decision == "approved" and vet.user_id:
        active_profile(db, vet.user_id, ["health"], vet.district)
    vet.status, vet.reviewed_by, vet.review_note = payload.decision, actor.user_id, payload.reason
    event(db, actor, vet, "veterinary_directory", payload.decision, payload.reason)
    db.commit()
    return vet_view(vet, actor)
