"""Exercise health and early-warning scoping against the isolated CI service."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from app.ilms.access import Actor, get_actor
from app.ilms.identity_models import Profile
from app.ilms.records_models import IlmsAnimal, IlmsFarm
from app.main import app
from app.models.user import User
from app.shared.enums import AccountStatus, UserRole

ROOT = "/api/v1/ilms"


def stamp(hours=0):
    return datetime.now(timezone.utc) + timedelta(hours=hours)


def account(db, role, district="Jos South", *, community="Bukuru", species=None):
    uid = uuid4()
    db.add(User(id=uid, full_name=f"Test {role}", phone=str(uid.int)[-16:],
               hashed_password="ci-dependency-override", role=UserRole.FARMER, status=AccountStatus.ACTIVE))
    db.flush()
    db.add(Profile(user_id=uid, role=role, district=district, community=community,
                   species=species or [], onboarding_complete=True, privacy_accepted_at=stamp()))
    db.flush()
    return Actor(uid, role, district)


def as_actor(actor):
    app.dependency_overrides[get_actor] = lambda: actor


def owned_farm(db, farmer):
    farm = IlmsFarm(owner_id=farmer.user_id, name="CI farm", district=farmer.district,
                    community="Bukuru", farm_type="livestock", preferences={"species": ["cattle"]}, active=True)
    db.add(farm)
    db.flush()
    animal = IlmsAnimal(farm_id=farm.id, name="CI livestock", species="cattle", kind="group",
                        unidentified_count=5, status="active")
    db.add(animal)
    db.flush()
    return animal.id


def test_health_case_is_scoped_and_only_a_reviewed_vet_verifies(client, db_session):
    farmer = account(db_session, "farmer")
    outsider = account(db_session, "farmer", "Jos North")
    officer = account(db_session, "health")
    supervisor = account(db_session, "supervisor")
    animal = owned_farm(db_session, farmer)
    db_session.commit()
    try:
        as_actor(farmer)
        case = client.post(f"{ROOT}/health/reports", json={"animal_id": str(animal),
                    "symptoms": "Reported symptoms for clinician review", "affected_count": 2,
                    "onset_at": stamp(-2).isoformat(), "urgency": "urgent"})
        assert case.status_code == 201, case.text
        case_id = case.json()["id"]
        assert case.json()["clinical_status"] == "not_evaluated"
        assert case.json()["risk_flags"][0]["code"] == "reporter_priority"
        url = f"{ROOT}/health/cases/{case_id}"
        filters = {"farmer_id": str(farmer.user_id), "district": farmer.district}
        as_actor(outsider)
        assert client.get(url).status_code == 404
        assert client.get(f"{ROOT}/health/cases", params=filters).json()["items"] == []
        as_actor(officer)
        assert client.get(f"{ROOT}/health/cases", params=filters).json()["items"][0]["id"] == case_id
        assert client.get(f"{ROOT}/health/cases", params={**filters, "district": "Wase"}).json()["items"] == []
        assert client.post(url + "/actions", json={"action": "review"}).status_code == 200
        assert client.post(url + "/actions", json={"action": "verify", "note": "Reviewed"}).status_code == 403
        vet = client.post(f"{ROOT}/health/veterinary-directory", json={"user_id": str(officer.user_id),
            "district": officer.district, "name": "CI veterinarian", "practice": "CI practice",
            "credential_reference": "CI private evidence", "public_contact": "CI office contact"})
        assert vet.status_code == 201, vet.text
        choices = f"{ROOT}/extension/participants"
        params = {"district": officer.district, "kind": "vet", "search": "CI veterinarian"}
        assert client.get(choices, params=params).json()["items"] == []
        assert client.post(f"{ROOT}/health/veterinary-directory/{vet.json()['id']}/review",
                           json={"decision": "approved", "reason": "Source reviewed"}).status_code == 403
        as_actor(supervisor)
        approved = client.post(f"{ROOT}/health/veterinary-directory/{vet.json()['id']}/review",
                               json={"decision": "approved", "reason": "Source reviewed"})
        assert approved.status_code == 200, approved.text
        assert client.get(choices, params=params).status_code == 403
        officers = client.get(choices, params={**params, "kind": "health", "search": "Test health"}).json()
        assert str(officer.user_id) in {item["id"] for item in officers["items"]}
        as_actor(officer)
        assert client.get(choices, params=params).json() == {"items": [
            {"id": vet.json()["id"], "name": "CI veterinarian", "district": officer.district}], "has_more": False}
        verified = client.post(url + "/actions", json={"action": "verify", "note": "Reviewed by licensed officer"})
        assert verified.status_code == 200, verified.text
        assert verified.json()["clinical_status"] == "professionally_verified"
        as_actor(farmer)
        directory = client.get(f"{ROOT}/health/veterinary-directory")
        assert directory.status_code == 200
        assert "credential_reference" not in directory.json()["items"][0]
    finally:
        app.dependency_overrides.pop(get_actor, None)


def test_alert_reaches_eligible_farmer_without_illness_report(client, db_session):
    relevant = account(db_session, "farmer", species=["cattle"])
    wrong_locality = account(db_session, "farmer", community="Other village", species=["cattle"])
    wrong_species = account(db_session, "farmer", species=["goat"])
    officer = account(db_session, "health")
    supervisor = account(db_session, "supervisor")
    db_session.commit()
    try:
        as_actor(officer)
        draft = client.post(f"{ROOT}/advisories", json={"title": "Institutional notice",
            "source_name": "CI official source", "source_reference": "REFERENCE-CI", "district": officer.district,
            "locality": "Bukuru", "species": ["cattle"], "guidance": "See the approved official notice.",
            "expires_at": stamp(24).isoformat()})
        assert draft.status_code == 201, draft.text
        alert = f"{ROOT}/advisories/{draft.json()['id']}"
        assert client.post(alert + "/publish").status_code == 403
        as_actor(supervisor)
        assert client.post(alert + "/publish").status_code == 409
        assert client.post(alert + "/approve", json={"reason": "Source independently reviewed"}).status_code == 200
        assert client.post(alert + "/publish").status_code == 200
        assert client.post(alert + "/publish").status_code == 200
        for other in (wrong_locality, wrong_species):
            as_actor(other)
            assert client.get(alert).status_code == 404
        as_actor(relevant)
        assert client.get(f"{ROOT}/health/reports").json()["items"] == []
        assert client.get(alert).json()["in_app"]["acknowledged_at"] is None
        seen = client.post(alert + "/viewed").json()
        assert seen["in_app"]["viewed_at"] and not seen["in_app"]["acknowledged_at"]
        assert client.post(alert + "/acknowledge").json()["in_app"]["acknowledged_at"]
        as_actor(supervisor)
        metrics = client.get(alert + "/delivery").json()
        assert metrics == {"in_app": {"available": 1, "viewed": 1, "acknowledged": 1}, "external": []}
    finally:
        app.dependency_overrides.pop(get_actor, None)


def test_extension_assignment_and_visit_remain_tenant_scoped(client, db_session):
    farmer = account(db_session, "farmer")
    coordinator = account(db_session, "coordinator")
    worker = account(db_session, "extension")
    unassigned_worker = account(db_session, "extension")
    db_session.commit()
    try:
        as_actor(farmer)
        draft = client.post(f"{ROOT}/extension/requests", json={"district": farmer.district,
                            "category": "records", "description": "Need help with farm records"})
        assert draft.status_code == 201, draft.text
        request = f"{ROOT}/extension/requests/{draft.json()['id']}"
        as_actor(unassigned_worker)
        assert client.get(request).status_code == 404
        as_actor(coordinator)
        assign = client.post(f"{ROOT}/extension/assignments", json={"district": coordinator.district,
                             "farmer_id": str(farmer.user_id), "worker_id": str(worker.user_id)})
        assert assign.status_code == 201, assign.text
        assert client.post(request + "/actions", json={"action": "assign",
                                                       "worker_id": str(worker.user_id)}).status_code == 200
        as_actor(worker)
        assignments = f"{ROOT}/extension/assignments"
        requests = f"{ROOT}/extension/requests"
        filters = {"farmer_id": str(farmer.user_id), "district": worker.district}
        page = client.get(assignments, params={"search": "FARMER"}).json()
        assert page["has_more"] is False
        assert page["items"][0]["farmer_name"] == "Test farmer"
        assert page["items"][0]["worker_name"] == "Test extension"
        assert client.get(assignments, params={"search": "extension"}).json()["items"] == []
        assert client.get(requests, params=filters).json()["items"][0]["id"] == draft.json()["id"]
        assert client.get(requests, params={**filters, "district": "Bassa"}).json()["items"] == []
        assert client.get(requests, params={**filters, "farmer_id": str(uuid4())}).json()["items"] == []
        assert client.post(request + "/actions", json={"action": "start"}).status_code == 200
        visit = client.post(f"{ROOT}/extension/activities", json={"district": worker.district,
                            "farmer_id": str(farmer.user_id), "support_id": draft.json()["id"],
                            "kind": "visit", "title": "Record review", "due_at": stamp(24).isoformat()})
        assert visit.status_code == 201, visit.text
        action = f"{ROOT}/extension/activities/{visit.json()['id']}/actions"
        assert client.post(action, json={"action": "complete", "outcome": "Supported record setup"}).status_code == 200
        as_actor(unassigned_worker)
        assert client.get(assignments, params={"search": "farmer"}).json()["items"] == []
        assert client.get(requests, params=filters).json()["items"] == []
        assert client.get(f"{ROOT}/extension/activities").json()["items"] == []
        assert client.post(action, json={"action": "cancel", "outcome": "Not authorized"}).status_code == 404
        as_actor(farmer)
        assert client.get(f"{ROOT}/extension/activities").json()["items"][0]["status"] == "completed"
    finally:
        app.dependency_overrides.pop(get_actor, None)


def test_participant_choices_follow_assignment_eligibility_and_district_permissions(client, db_session):
    coordinator = account(db_session, "coordinator")
    officer = account(db_session, "health")
    worker = account(db_session, "extension")
    crop = account(db_session, "crop")
    remote = account(db_session, "farmer", "Jos North")
    outsider = account(db_session, "farmer", "Jos North")
    suspended = account(db_session, "farmer")
    incomplete = account(db_session, "crop")
    prefix = str(uuid4())
    for index, person in enumerate((crop, remote, outsider, suspended, incomplete, worker)):
        db_session.get(User, person.user_id).full_name = f"{prefix} Choice {index}"
    db_session.get(User, suspended.user_id).status = AccountStatus.SUSPENDED
    db_session.get(Profile, incomplete.user_id).onboarding_complete = False
    for person, active in ((remote, True), (remote, True), (outsider, False)):
        db_session.add(IlmsFarm(owner_id=person.user_id, name=f"Farm {uuid4()}", district=coordinator.district,
                                community="Bukuru", farm_type="livestock", preferences={}, active=active))
    db_session.commit()
    url = f"{ROOT}/extension/participants"
    params = {"district": coordinator.district, "kind": "farmer", "search": prefix.upper(), "limit": 1}
    try:
        as_actor(coordinator)
        for index, person in enumerate((crop, remote)):
            page = client.get(url, params={**params, "offset": index}).json()
            assert page == {"items": [{"id": str(person.user_id), "name": f"{prefix} Choice {index}",
                                       "district": coordinator.district}], "has_more": index == 0}
        assert client.get(url, params={**params, "search": prefix + "%"}).json()["items"] == []
        assert client.get(url, params={**params, "district": "Jos North"}).status_code == 403
        assert client.get(url, params={**params, "kind": "health"}).status_code == 403
        for invalid in ({"kind": "admin"}, {"offset": -1}, {"limit": 101}, {"district": "unknown"}):
            assert client.get(url, params={**params, **invalid}).status_code == 422
        assert client.post(f"{ROOT}/extension/assignments", json={"district": coordinator.district,
                           "farmer_id": str(incomplete.user_id), "worker_id": str(worker.user_id)}).status_code == 422
        for actor in (coordinator, officer):
            as_actor(actor)
            choices = client.get(url, params={**params, "kind": "extension"}).json()
            assert choices["items"][0]["id"] == str(worker.user_id)
        for actor in (worker, crop, officer):
            as_actor(actor)
            assert client.get(url, params=params).status_code == 403
    finally:
        app.dependency_overrides.pop(get_actor, None)


def test_farmer_submission_keys_are_per_actor_and_workflow(client, db_session):
    farmer = account(db_session, "farmer")
    other = account(db_session, "farmer")
    officer = account(db_session, "health")
    animal_id = owned_farm(db_session, farmer)
    db_session.commit()
    key = str(uuid4())
    reports = f"{ROOT}/health/reports"
    requests = f"{ROOT}/extension/requests"
    report = {"idempotency_key": key, "animal_id": str(animal_id), "onset_at": stamp(-1).isoformat(),
              "symptoms": "Synthetic reported observation", "urgency": "routine", "affected_count": 1}
    support = {"idempotency_key": key, "district": farmer.district, "category": "records",
               "description": "Help reviewing my farm records"}
    try:
        as_actor(farmer)
        submitted = client.post(reports, json=report)
        assert submitted.status_code == 201, submitted.text
        case_id = submitted.json()["id"]
        as_actor(officer)
        assert client.post(f"{ROOT}/health/cases/{case_id}/actions", json={"action": "review"}).status_code == 200
        as_actor(farmer)
        retried = client.post(reports, json=report).json()
        assert retried["id"] == case_id and retried["status"] == "in_review"
        assert client.post(reports, json={**report, "affected_count": 2}).status_code == 409
        assert len(client.get(reports).json()["items"]) == 1
        original = client.post(requests, json=support)
        assert original.status_code == 201, original.text
        assert client.post(requests, json=support).json()["id"] == original.json()["id"]
        assert client.post(requests, json={**support, "category": "other"}).status_code == 409
        assert len(client.get(requests).json()["items"]) == 1
        as_actor(other)
        assert client.post(requests, json=support).json()["id"] != original.json()["id"]
        assert client.post(reports, json=report).status_code in (403, 404)
        assert client.get(reports).json()["items"] == []
    finally:
        app.dependency_overrides.pop(get_actor, None)
