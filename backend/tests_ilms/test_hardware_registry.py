"""Exercise native tracker claim without external device or provider traffic."""
from datetime import timedelta
from secrets import token_urlsafe
from uuid import UUID

import pytest
from sqlalchemy import select

from app.ilms.access import digest, utcnow
from app.ilms.gps_models import TrackerAudit, TrackerDevice
from app.ilms.hardware_registry_models import HardwareRegistry
from app.ilms.identity_models import AuthSession, Profile
from app.ilms.records_models import IlmsFarm
from app.models.user import User
from app.shared.enums import AccountStatus, UserRole


@pytest.fixture
def registry(client, db_session):
    actors = {}
    at = utcnow()
    for index, (key, role, district) in enumerate([
        ("owner", "farmer", "Bassa"), ("other", "farmer", "Bassa"),
        ("admin", "admin", "Bassa"), ("outside", "admin", "Jos North"),
    ]):
        token = token_urlsafe(32)
        u = User(full_name=key, phone=f"080{index:08d}", hashed_password="ci-fixture-unused",
                 role=UserRole.ADMIN if role == "admin" else UserRole.FARMER, status=AccountStatus.ACTIVE)
        db_session.add(u)
        db_session.flush()
        db_session.add(Profile(user_id=u.id, role=role, district=district, privacy_accepted_at=at,
                               onboarding_complete=True))
        db_session.add(AuthSession(user_id=u.id, access_digest=digest("access", token),
                                   refresh_digest=digest("refresh", token_urlsafe(32)), created_at=at,
                                   access_expires_at=at+timedelta(hours=1), refresh_expires_at=at+timedelta(hours=2)))
        actors[key] = (u.id, {"Authorization": f"Bearer {token}"})
    farm_ids = {}
    for label, owner in (("intended", "owner"), ("wrong-farm", "owner"), ("other-farm", "other")):
        f = IlmsFarm(owner_id=actors[owner][0], name=label, district="Bassa", community="CI")
        db_session.add(f)
        db_session.flush()
        farm_ids[label] = f.id
    db_session.commit()
    base = str(client.app.url_path_for("provision")).removesuffix("/devices")
    return base, actors, farm_ids


def provision(client, base, farm_id, admin, serial="CI-TRACK-REG-1"):
    result = client.post(base + "/devices", headers=admin, json={
        "farm_id": str(farm_id), "serial": serial, "capabilities": ["coordinates"],
    })
    assert result.status_code == 201, result.text
    return result.json()["id"]


def claim_body(p):
    return {"registration_code": p["registration_code"], "claim_secret": p["claim_secret"]}


SETUP = {"hardware_uid": "CI-HW-1", "display_name": "CI tag", "model": "CI collar", "mqtt_identity": "ci-broker-id"}


def test_native_provision_scope_single_use_and_activation(registry, client, db_session):
    base, actors, farms = registry
    admin, owner, other, outside = [actors[k][1] for k in ("admin", "owner", "other", "outside")]
    device_id = provision(client, base, farms["intended"], admin)
    route = base + "/devices/" + device_id
    assert client.post(route + "/hardware", headers=outside, json=SETUP).status_code == 404
    assert client.post(route + "/hardware", headers=owner, json=SETUP).status_code == 404
    created = client.post(route + "/hardware", headers=admin, json=SETUP)
    assert created.status_code == 201, created.text
    assert "no-store" in created.headers["cache-control"]
    values = claim_body(created.json())
    row = db_session.get(HardwareRegistry, UUID(device_id))
    assert row.claim_secret_hash.startswith("$argon2id$")
    assert row.claim_secret_hash != values["claim_secret"]
    assert row.registration_code_digest != values["registration_code"]
    assert client.put(route + "/status", headers=admin, json={"status": "active"}).status_code == 409

    path = base + f"/farms/{farms['intended']}/claim"
    assert client.post(path, headers=other, json=values).status_code == 404
    assert client.post(base + f"/farms/{farms['wrong-farm']}/claim", headers=owner, json=values).status_code == 400
    assert client.post(base + f"/farms/{farms['other-farm']}/claim", headers=other, json=values).status_code == 400
    accepted = client.post(path, headers=owner, json=values)
    assert accepted.status_code == 200, accepted.text
    assert accepted.json() == {"device_id": device_id}
    assert "no-store" in accepted.headers["cache-control"]
    db_session.expire_all()
    assert row.claimed_by == actors["owner"][0]
    assert row.claim_secret_hash is None and row.registration_code_digest is None
    tracker = db_session.get(TrackerDevice, UUID(device_id))
    assert tracker.farm_id == farms["intended"] and tracker.status == "pending"
    assert client.post(path, headers=owner, json=values).status_code == 400
    assert client.post(route + "/hardware/claim-credential", headers=admin).status_code == 409
    assert client.put(route + "/status", headers=admin, json={"status": "active"}).status_code == 200
    assert client.put(route + "/status", headers=admin, json={"status": "revoked"}).status_code == 200
    assert client.put(route + "/status", headers=admin, json={"status": "active"}).status_code == 409
    audit = db_session.scalars(select(TrackerAudit).where(TrackerAudit.resource_id == UUID(device_id))).all()
    assert "native_claimed" in {item.action for item in audit}
    assert all(item.note is None for item in audit)


def test_claim_expiry_lockout_rotation_and_physical_identity_uniqueness(registry, client, db_session):
    base, actors, farms = registry
    admin, owner = [actors[k][1] for k in ("admin", "owner")]
    device_id = provision(client, base, farms["intended"], admin)
    route = base + "/devices/" + device_id
    values = claim_body(client.post(route + "/hardware", headers=admin, json=SETUP).json())
    other_id = provision(client, base, farms["intended"], admin, serial="CI-TRACK-REG-2")
    assert client.post(base + "/devices/" + other_id + "/hardware", headers=admin, json=SETUP).status_code == 409
    row = db_session.get(HardwareRegistry, UUID(device_id))
    row.claim_expires_at = utcnow() - timedelta(minutes=1)
    db_session.commit()
    path = base + f"/farms/{farms['intended']}/claim"
    assert client.post(path, headers=owner, json=values).status_code == 400
    valid = claim_body(client.post(route + "/hardware/claim-credential", headers=admin).json())
    bad = {**valid, "claim_secret": token_urlsafe(32)}
    for _ in range(5):
        assert client.post(path, headers=owner, json=bad).status_code == 400
    assert client.post(path, headers=owner, json=valid).status_code == 429
    db_session.expire_all()
    assert row.claim_attempts == 5 and row.claim_locked_until > utcnow()
    assert client.put(route + "/status", headers=admin, json={"status":"suspended"}).status_code == 200
    assert client.post(path, headers=owner, json=valid).status_code == 400
    rotated = claim_body(client.post(route + "/hardware/claim-credential", headers=admin).json())
    assert client.post(path, headers=owner, json=valid).status_code == 400
    assert client.post(path, headers=owner, json=rotated).status_code == 200
