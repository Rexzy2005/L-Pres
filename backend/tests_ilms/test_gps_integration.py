from datetime import datetime, timedelta, timezone
from secrets import token_urlsafe

import pytest
from sqlalchemy import select

from app.ilms.access import digest
from app.ilms.gps_blocks import blocks_sale
from app.ilms.identity_models import AuthSession, Profile
from app.ilms.records_models import IlmsAnimal, IlmsAnimalIdentifier, IlmsFarm, IlmsFarmRecord, IlmsSpecies
from app.models.user import User
from app.shared.enums import AccountStatus, UserRole


def utcnow():
    return datetime.now(timezone.utc)


def headers(token):
    return {"Authorization": f"Bearer {token}"}


@pytest.fixture
def actors(db_session):
    db = db_session
    out = {}
    at = utcnow()
    for n, (key, role, district) in enumerate([
        ("owner", "farmer", "Bassa"), ("other", "farmer", "Jos North"), ("admin", "admin", "Bassa"),
        ("security", "security", "Bassa"), ("external", "security", "Jos North"),
    ]):
        token = token_urlsafe(32)
        user = User(full_name=key, phone=f"080{n:08d}", hashed_password="ci-fixture-unused",
                    role=UserRole.ADMIN if role == "admin" else UserRole.FARMER, status=AccountStatus.ACTIVE)
        db.add(user)
        db.flush()
        db.add(Profile(user_id=user.id, role=role, district=district, privacy_accepted_at=at,
                       onboarding_complete=True))
        db.add(AuthSession(user_id=user.id, access_digest=digest("access", token),
                           refresh_digest=digest("refresh", token_urlsafe(32)), created_at=at,
                           access_expires_at=at+timedelta(hours=1), refresh_expires_at=at+timedelta(hours=2)))
        out[key] = {"user_id": user.id, "headers": headers(token)}
    if not db.get(IlmsSpecies, "cattle"):
        db.add(IlmsSpecies(code="cattle", label="Cattle"))
    farm = IlmsFarm(owner_id=out["owner"]["user_id"], name="CI test farm", district="Bassa", community="CI")
    db.add(farm)
    db.flush()
    animal = IlmsAnimal(farm_id=farm.id, species="cattle", name="CI cattle A", kind="individual")
    second = IlmsAnimal(farm_id=farm.id, species="cattle", name="CI cattle B", kind="individual")
    db.add_all([animal, second])
    db.flush()
    db.add_all([IlmsAnimalIdentifier(animal_id=row.id, issuer="test", value=row.name,
                                     issuer_normalized="test", value_normalized=row.name.lower())
                for row in [animal, second]])
    out.update(farm_id=farm.id, animal_id=animal.id, second_id=second.id)
    db.commit()
    return out


@pytest.fixture
def tracking(client):
    return str(client.app.url_path_for("provision")).removesuffix("/devices")


@pytest.fixture
def tracker(client, tracking, actors):
    resp = client.post(tracking+"/devices", headers=actors["admin"]["headers"],
                       json={"farm_id": str(actors["farm_id"]), "serial": "CI-TRACKER-1",
                             "capabilities": ["coordinates", "connectivity", "battery"], "stale_after_seconds": 180})
    assert resp.status_code == 201, resp.text
    body = resp.json()
    route = tracking+"/devices/"+body["id"]
    token = body["ingest_token"]
    assert "no-store" in resp.headers["cache-control"]
    assert client.put(route+"/status", headers=actors["admin"]["headers"], json={"status": "active"}).status_code == 200
    created = client.put(route+"/association", headers=actors["owner"]["headers"],
                         json={"animal_id": str(actors["animal_id"])})
    assert created.status_code == 200, created.text
    return route, token, datetime.fromisoformat(created.json()["started_at"]), created.json()["id"]


def test_device_payload_guards_replay_and_ordering(client, actors, tracker):
    route, token, start, association = tracker
    path = route+"/telemetry"
    event = {"event_id": "second", "kind": "position", "observed_at": (start+timedelta(seconds=30)).isoformat(),
             "latitude": 9.8, "longitude": 8.9, "accuracy_m": 12, "battery": 55}
    assert client.post(path, json=event).status_code == 401
    assert client.post(path, json={**event, "latitude": 91}, headers=headers(token)).status_code == 422
    assert client.post(path, json={**event, "kind": "tamper", "latitude": None, "longitude": None, "accuracy_m": None},
                       headers=headers(token)).status_code == 422
    assert client.post(path, content="x"*8193, headers={**headers(token), "Content-Type": "application/json"}).status_code == 413
    first = client.post(path, json=event, headers=headers(token))
    assert first.status_code == 200, first.text
    retry = client.post(path, json=event, headers=headers(token))
    assert retry.json() == {"accepted": True, "duplicate": True, "cursor": first.json()["cursor"]}
    assert client.post(path, json={**event, "latitude": 8.8}, headers=headers(token)).status_code == 409
    older = {"event_id": "first", "kind": "position", "observed_at": (start+timedelta(seconds=1)).isoformat(),
             "latitude": 9.7, "longitude": 8.9}
    assert client.post(path, json=older, headers=headers(token)).status_code == 200
    latest = client.get(route+"/latest", headers=actors["owner"]["headers"])
    assert latest.status_code == 200, latest.text
    assert latest.json()["position"]["id"] == "second"
    assert latest.json()["position"]["association_id"] == association
    assert latest.json()["battery"] == 55
    assert client.get(route+"/latest", headers=actors["other"]["headers"]).status_code == 404
    assert client.get(route+"/latest", headers=actors["admin"]["headers"]).status_code == 404
    assert client.get(route+"/updates", headers=actors["owner"]["headers"]).json()["items"][1]["id"] == "first"


def test_reassignment_and_rotation_do_not_relabel_history(client, actors, tracker):
    route, token, start, original = tracker
    replacement = client.put(route+"/association", headers=actors["owner"]["headers"],
                             json={"animal_id": str(actors["second_id"])})
    assert replacement.status_code == 200, replacement.text
    reassigned = datetime.fromisoformat(replacement.json()["started_at"])
    event = {"event_id": "delayed", "kind": "position",
             "observed_at": (start+(reassigned-start)/2).isoformat(), "latitude": 9.8, "longitude": 8.9}
    assert client.post(route+"/telemetry", json=event, headers=headers(token)).status_code == 200
    oldhistory = client.get(route+"/history", headers=actors["owner"]["headers"]).json()
    assert oldhistory["items"][0]["association_id"] == original
    assert client.get(route+"/latest", headers=actors["owner"]["headers"]).json()["position"] is None
    next_token = client.post(route+"/credential", headers=actors["admin"]["headers"]).json()["ingest_token"]
    assert client.post(route+"/telemetry", json=event, headers=headers(token)).status_code == 401
    assert client.post(route+"/telemetry", json=event, headers=headers(next_token)).status_code == 200
    assert client.put(route+"/status", json={"status": "revoked"}, headers=actors["admin"]["headers"]).status_code == 200
    assert client.post(route+"/telemetry", json=event, headers=headers(next_token)).status_code == 401


def test_case_access_precision_and_loss_update_are_independent(client, tracking, actors, tracker, db_session):
    farm_path = tracking+"/farms/"+str(actors["farm_id"])
    route, _, _, _ = tracker
    admin, officer, owner = [actors[role]["headers"] for role in ("admin", "security", "owner")]
    assert client.put(farm_path+"/security-grants", headers=admin,
                      json={"officer_id": str(actors["external"]["user_id"]), "precise": True}).status_code == 422
    grant = {"officer_id": str(actors["security"]["user_id"]), "precise": False}
    assert client.put(farm_path+"/security-grants", headers=admin, json=grant).status_code == 200
    assert client.get(route+"/latest", headers=officer).status_code == 404
    assert client.get(farm_path+"/incidents", headers=officer).status_code == 200
    assert client.put(farm_path+"/security-grants", headers=admin, json={**grant, "precise": True}).status_code == 200
    assert client.get(route+"/latest", headers=officer).status_code == 200
    body = {"animal_id": str(actors["animal_id"]), "kind": "suspected_theft", "quantity": 1,
            "observed_at": utcnow().isoformat(), "note": "Synthetic case fixture, no location data"}
    created = client.post(tracking+"/incidents", headers=owner, json=body)
    assert created.status_code == 201, created.text
    assert client.post(tracking+"/incidents", headers=owner, json=body).status_code == 409
    assert blocks_sale(db_session, actors["animal_id"])
    casepath = tracking+"/incidents/"+created.json()["id"]
    assert client.patch(casepath, headers=owner, json={"action": "confirm_theft", "note": "Unavailable case action"}).status_code == 403
    assert client.patch(casepath, headers=officer, json={"action": "review", "note": "Review performed"}).status_code == 200
    loss = client.patch(casepath, headers=officer, json={"action": "confirm_loss", "note": "Confirmed synthetic permanent loss"})
    assert loss.status_code == 200, loss.text
    assert loss.json()["status"] == "confirmed_loss"
    assert client.patch(casepath, headers=officer, json={"action": "confirm_loss", "note": "Duplicate attempt"}).status_code == 409
    db_session.expire_all()
    assert db_session.get(IlmsAnimal, actors["animal_id"]).status == "lost"
    assert db_session.scalar(select(IlmsFarmRecord.population_delta).where(IlmsFarmRecord.animal_id == actors["animal_id"],
                                                                           IlmsFarmRecord.activity == "confirmed_loss")) == -1
    assert client.get(route+"/latest", headers=owner).json()["association"] is None
    assert client.delete(farm_path+"/security-grants/"+str(actors["security"]["user_id"]), headers=admin).status_code == 204
    assert client.get(casepath, headers=officer).status_code == 404


def test_tracking_discovery_returns_only_authorized_farm_metadata(client, tracking, actors):
    path = tracking + "/farms"
    farmer, officer, external, admin = (actors[key]["headers"] for key in ("owner", "security", "external", "admin"))
    farm_id = str(actors["farm_id"])
    mine = client.get(path, headers=farmer).json()
    assert mine["items"][0]["id"] == farm_id
    assert mine["items"][0]["may_view_locations"] is True
    assert client.get(path, headers=officer).json()["items"] == []
    admin_farms = client.get(path, headers=admin).json()["items"]
    assert admin_farms[0]["may_view_locations"] is False
    grants_path = f"{path}/{farm_id}/security-grants"
    assert client.get(grants_path, headers=farmer).status_code == 404
    allowed = client.get(grants_path, headers=admin).json()["items"]
    assert [officer["officer_id"] for officer in allowed] == [str(actors["security"]["user_id"])]
    assert allowed[0]["assigned"] is False
    grant = {"officer_id": str(actors["security"]["user_id"]), "precise": False}
    assert client.put(grants_path, headers=admin, json=grant).status_code == 200
    scoped = client.get(path, headers=officer).json()["items"]
    assert len(scoped) == 1 and scoped[0]["id"] == farm_id
    assert scoped[0]["may_view_locations"] is False
    assert "latitude" not in scoped[0] and "longitude" not in scoped[0]
    assert client.get(path, headers=external).json()["items"] == []
    assert client.put(grants_path, headers=admin, json={**grant, "precise": True}).status_code == 200
    assert client.get(path, headers=officer).json()["items"][0]["may_view_locations"] is True
