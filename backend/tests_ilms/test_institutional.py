"""Institutional counts must not widen workspace authorization."""

from uuid import uuid4

import pytest

from app.ilms.access import Actor, get_actor
from app.ilms.identity_models import Profile
from app.main import app
from app.shared.enums import AccountStatus
from tests_ilms.dashboard_fixture import PASSWORD, grant, person


def test_metric_scope_does_not_follow_client_district(client):
    supervisor = Actor(user_id=uuid4(), role="supervisor", district="Jos South")
    endpoint = "/api/v1/ilms/institutional/metrics"
    assert client.get(endpoint, params={"area": "registry", "district": "Jos South"}).status_code == 401
    app.dependency_overrides[get_actor] = lambda: supervisor
    try:
        assert client.get(endpoint, params={"area": "registry", "district": "Bassa"}).status_code == 403
        assert client.get(endpoint, params={"area": "security", "district": "Jos South"}).status_code == 403
        valid = client.get(endpoint, params={"area": "registry", "district": "Jos South"})
        assert valid.status_code == 200, valid.text
        assert valid.json()["totals"] == {"registeredFarms": 0, "registeredLivestockEntries": 0}
        assert client.get(endpoint, params={"area": "registry", "district": "Jos South",
                          "from_date": "2026-12-17", "through_date": "2026-12-16"}).status_code == 422
    finally:
        app.dependency_overrides.pop(get_actor, None)


BASE = "/api/v1/ilms"
QUEUE = BASE + "/institutional/verifications"
SCOPE = BASE + "/institutional/scope"
METRICS = BASE + "/institutional/metrics"
ACCOUNTS = BASE + "/staff/accounts"


@pytest.mark.parametrize("role,permission,area", [
    ("health", "review-health", "health"),
    ("value", "moderate-market", "trade"),
    ("coordinator", "manage-extension", "extension"),
])
def test_specialist_report_scope_is_per_permission(client, monkeypatch, role, permission, area):
    actor = Actor(uuid4(), role, "Jos South", scoped_grants=frozenset({
        (permission, "Bassa"), ("publish-advisories", "Mangu"),
    }))
    monkeypatch.setitem(app.dependency_overrides, get_actor, lambda: actor)
    scope = client.get(SCOPE).json()
    assert scope["districts"] == ["Bassa", "Jos South", "Mangu"]
    assert scope["reports"] == {area: ["Bassa", "Jos South"]}
    assert scope["permissions"][permission] == ["Bassa", "Jos South"]
    for district in scope["reports"][area]:
        response = client.get(METRICS, params={"area": area, "district": district,
                                              "from_date": "2026-01-01", "through_date": "2026-01-01"})
        assert response.status_code == 200, response.text
        assert response.json()["district"] == district
        assert response.json()["breakdowns"]
    assert client.get(METRICS, params={"area": area, "district": "Mangu"}).status_code == 403
    assert client.get(QUEUE).status_code == 403


def test_staff_discovery_rejects_anonymous_and_farmer(client, monkeypatch):
    for endpoint in (QUEUE, SCOPE):
        assert client.get(endpoint).status_code == 401
    farmer = Actor(uuid4(), "farmer", "Bassa")
    monkeypatch.setitem(app.dependency_overrides, get_actor, lambda: farmer)
    for endpoint in (QUEUE, SCOPE):
        assert client.get(endpoint).status_code == 403


def test_supervisor_verifies_without_account_access(client, db_session):
    supervisor = person(db_session, "08090000901", "supervisor", "Jos South", "Supervisor")
    local = person(db_session, "08090000902", "farmer", "Jos South", "Local farmer")
    outside = person(db_session, "08090000903", "crop", "Bassa", "Other farmer")
    suspended = person(db_session, "08090000904", "farmer", "Jos South", "Suspended farmer")
    suspended.status = AccountStatus.SUSPENDED
    incomplete = person(db_session, "08090000905", "crop", "Jos South", "Incomplete farmer")
    db_session.get(Profile, incomplete.id).onboarding_complete = False
    person(db_session, "08090000906", "partner", "Jos South", "Market partner")
    admin = person(db_session, "08090000907", "admin", "Bassa", "Administrator")
    db_session.commit()

    login = client.post(BASE + "/auth/login", json={"phone": supervisor.phone, "password": PASSWORD})
    assert login.status_code == 200, login.text
    headers = {"Authorization": "Bearer " + login.json()["accessToken"]}
    assert client.get(ACCOUNTS, headers=headers).status_code == 403
    assert client.get(QUEUE, headers=headers, params={"offset": -1}).status_code == 422
    assert client.get(QUEUE, headers=headers, params={"limit": 101}).status_code == 422
    assert client.get(QUEUE, headers=headers).json()["items"] == [
        {"id": str(local.id), "fullName": local.full_name, "role": "livestock-farmer", "district": "Jos South"}
    ]
    body = {"reference": "CI review 1", "expectedVerifiedAt": None}
    assert client.post(f"{ACCOUNTS}/{outside.id}/verification", headers=headers, json=body).status_code == 404
    result = client.post(f"{ACCOUNTS}/{local.id}/verification", headers=headers, json=body)
    assert result.status_code == 200, result.text
    assert set(result.json()) == {"id", "verifiedAt"}
    assert result.json()["verifiedAt"]
    assert client.get(QUEUE, headers=headers).json()["items"] == []

    next_local = person(db_session, "08090000908", "farmer", "Jos South", "Next farmer")
    grant(db_session, supervisor.id, admin.id, "verify-farmers", "Bassa")
    db_session.commit()
    assert client.get(SCOPE, headers=headers).json()["permissions"]["verify-farmers"] == ["Bassa", "Jos South"]
    first = client.get(QUEUE, headers=headers, params={"limit": 1}).json()["items"]
    assert first == [{"id": str(outside.id), "fullName": outside.full_name, "role": "crop-farmer", "district": "Bassa"}]
    assert client.get(QUEUE, headers=headers, params={"offset": 1}).json()["items"][0]["id"] == str(next_local.id)
    assert client.post(f"{ACCOUNTS}/{outside.id}/verification", headers=headers, json=body).status_code == 200
    assert len(client.get(QUEUE, headers=headers).json()["items"]) == 1
    assert client.get(ACCOUNTS, headers=headers).status_code == 403

    # An old queue, even one which omits the version, must not replace a decision.
    path = f"{ACCOUNTS}/{local.id}/verification"
    assert client.post(path, headers=headers, json={"reference": "Other evidence"}).status_code == 409
    grant(db_session, supervisor.id, admin.id, "manage-accounts", "Jos South")
    db_session.commit()
    assert client.post(path, headers=headers, json=body).status_code == 409
    correction = {"reference": "Reviewed correction", "expectedVerifiedAt": result.json()["verifiedAt"]}
    assert client.post(path, headers=headers, json=correction).status_code == 200
    assert client.post(path, headers=headers, json=correction).status_code == 409
    db_session.expire_all()
    assert db_session.get(Profile, local.id).verification_reference == "Reviewed correction"
