"""HTTP integration cases for own-account and institutional controls."""
from datetime import timedelta
from uuid import uuid4

from sqlalchemy import select

from app.core.security import get_password_hash
from app.ilms.access import utcnow
from app.ilms.identity_delivery import get_recovery_delivery
from app.ilms.identity_models import AuditEvent, Profile, Recovery
from app.models.user import User
from app.shared.enums import AccountStatus, UserRole

BASE = "/api/v1/ilms"
PHONE = "08012340000"
PASS = "fixture-login-password"


def register(client, phone=PHONE, role="livestock-farmer"):
    return client.post(BASE + "/auth/register", json={"fullName": "Test Farmer", "phone": phone, "password": PASS,
                                                     "role": role, "acceptedPrivacy": True})


def login(client, phone=PHONE, password=PASS):
    return client.post(BASE + "/auth/login", json={"phone": phone, "password": password})


def bearer(tokens):
    return {"Authorization": "Bearer " + tokens["accessToken"]}


def enroll(client, auth, district="Bassa"):
    return client.put(BASE + "/profile/onboarding", headers=auth, json={
        "lga": district, "community": "CI Community", "farmName": "CI Farm", "species": ["Cattle"],
    })


def create_user(db, role, district, phone):
    user_id = uuid4()
    db.add(User(id=user_id, phone=phone, full_name="CI Scoped User", hashed_password=get_password_hash(PASS),
                role=UserRole.INSTITUTIONAL_USER, status=AccountStatus.ACTIVE))
    db.flush()
    db.add(Profile(user_id=user_id, role=role, district=district, privacy_accepted_at=utcnow(), onboarding_complete=True))
    db.commit()
    return user_id


def test_first_farm_setup_is_atomic_and_preserves_existing_farms(client):
    assert register(client).status_code == 202
    auth = bearer(login(client).json())
    setup = {"lga": "Bassa", "community": "CI Community", "farmName": "CI Farm",
             "species": ["Cattle", "cattle"], "provisionFirstFarm": True}
    path = BASE + "/profile/onboarding"
    assert client.put(path, headers=auth, json={**setup, "community": "x" * 101}).status_code == 422
    assert not client.get(BASE + "/auth/me", headers=auth).json()["onboardingComplete"]
    for _ in range(2):
        saved = client.put(path, headers=auth, json=setup)
        assert saved.status_code == 200
    farms = BASE + "/farms"
    first, = client.get(farms, headers=auth).json()
    assert first["owner_id"] == saved.json()["id"]
    assert first["name"] == "CI Farm" and first["preferences"]["species"] == ["cattle"]
    assert client.get(BASE + "/animals", headers=auth).json() == []
    assert client.post(farms, headers=auth, json={
        "district": "Bassa", "community": "Elsewhere", "name": "Second holding",
    }).status_code == 201
    before = client.get(farms, headers=auth).json()
    assert client.put(path, headers=auth, json={**setup, "farmName": "New profile name"}).status_code == 200
    assert client.get(farms, headers=auth).json() == before


def test_crop_activation_provisions_livestock_without_converting_crop_farm(client):
    assert register(client, role="crop").status_code == 202
    auth = bearer(login(client).json())
    path = BASE + "/profile/onboarding"
    setup = {"lga": "Bassa", "community": "CI Community", "provisionFirstFarm": True}
    assert client.put(path, headers=auth, json=setup).status_code == 200
    farms = BASE + "/farms"
    assert client.get(farms, headers=auth).json() == []
    crop = client.post(farms, headers=auth, json={
        "district": "Bassa", "community": "CI Community", "name": "Crop holding",
    })
    assert crop.status_code == 201
    activation = {**setup, "activateLivestock": True, "farmName": "Livestock holding", "species": ["Cattle"]}
    assert client.put(path, headers=auth, json=activation).json()["role"] == "livestock-farmer"
    holdings = client.get(farms, headers=auth).json()
    assert sorted(f["farm_type"] for f in holdings) == ["crop", "livestock"]
    assert crop.json() in holdings


def test_registration_login_profile_refresh_and_logout(client):
    assert register(client, role="admin").status_code == 422
    assert register(client).status_code == 202
    assert register(client).json() == {"accepted": True}
    assert login(client, password="bad-password").status_code == 401
    signed = login(client)
    assert signed.status_code == 200
    tokens = signed.json()
    assert tokens["session"]["role"] == "livestock-farmer"
    assert not tokens["session"]["onboardingComplete"]
    assert enroll(client, bearer(tokens)).status_code == 200
    assert client.get(BASE + "/farms", headers=bearer(tokens)).json() == []
    prefs = {"healthAdvisories": True, "farmReminders": False, "messages": True, "exchangeUpdates": True, "extensionUpdates": False}
    saved = client.put(BASE + "/profile/preferences", headers=bearer(tokens), json=prefs)
    assert saved.status_code == 200
    assert saved.json()["notificationPreferences"] == prefs
    rotated = client.post(BASE + "/auth/refresh", json={"refreshToken": tokens["refreshToken"]})
    assert rotated.status_code == 200
    assert client.get(BASE + "/auth/me", headers=bearer(tokens)).status_code == 401
    assert client.post(BASE + "/auth/refresh", json={"refreshToken": tokens["refreshToken"]}).status_code == 401
    headers = bearer(rotated.json())
    assert client.get(BASE + "/auth/me", headers=headers).status_code == 200
    assert client.post(BASE + "/auth/logout", headers=headers).status_code == 204
    assert client.get(BASE + "/auth/me", headers=headers).status_code == 401


def test_throttled_credentials(client):
    assert register(client).status_code == 202
    for _ in range(5):
        assert login(client, password="wrong-fixture-password").status_code == 401
    assert login(client).status_code == 429


def test_private_recovery_code_single_use_and_revocation(client, db_session):
    assert register(client).status_code == 202
    before = login(client).json()
    resets = []
    assert client.get(BASE + "/auth/recovery/availability").json() == {"available": False, "channel": None}
    assert client.post(BASE + "/auth/recovery/request", json={"phone": PHONE}).status_code == 503

    class TestDelivery:
        configured = True

        def send(self, phone, code):
            resets.append((phone, code))
            return True

    client.app.dependency_overrides[get_recovery_delivery] = TestDelivery
    try:
        good = client.post(BASE + "/auth/recovery/request", json={"phone": PHONE})
        missing = client.post(BASE + "/auth/recovery/request", json={"phone": "08012340099"})
        assert good.status_code == missing.status_code == 202
        assert good.json() == missing.json()
        assert len(resets) == 1 and resets[0][0] == PHONE
        code = resets[0][1]
        row = db_session.scalar(select(Recovery).where(Recovery.consumed_at.is_(None)))
        assert len(row.code_digest) == 64 and row.code_digest != code
        new_password = "fixture-password-after-verification"
        payload = {"phone": PHONE, "code": code, "password": new_password}
        assert client.post(BASE + "/auth/recovery/complete", json={**payload, "code": "100000" if code != "100000" else "100001"}).status_code == 400
        assert client.post(BASE + "/auth/recovery/complete", json=payload).status_code == 204
        assert client.post(BASE + "/auth/recovery/complete", json=payload).status_code == 400
        assert client.get(BASE + "/auth/me", headers=bearer(before)).status_code == 401
        assert login(client, password=new_password).status_code == 200
    finally:
        client.app.dependency_overrides.pop(get_recovery_delivery, None)


def test_staff_role_invitation_district_and_scope_grant(client, db_session):
    admin_phone = "08012340001"
    create_user(db_session, "admin", "Bassa", admin_phone)
    admin = bearer(login(client, admin_phone).json())
    officer_id = create_user(db_session, "health", "Bassa", "08012340002")
    other_id = create_user(db_session, "extension", "Jos South", "08012340003")
    outside = client.patch(BASE + f"/staff/accounts/{other_id}/status", headers=admin, json={"active": False})
    assert outside.status_code == 404
    officer = bearer(login(client, "08012340002").json())
    assert client.get(BASE + "/staff/accounts", headers=officer).status_code == 403
    assert client.post(BASE + f"/staff/accounts/{officer_id}/grants", headers=admin,
                       json={"permission": "manage-permissions", "district": "Bassa"}).status_code == 403
    granted = client.post(BASE + f"/staff/accounts/{officer_id}/grants", headers=admin,
                          json={"permission": "read-audit", "district": "Bassa"})
    assert granted.status_code == 201
    assert client.get(BASE + "/staff/audit", headers=officer).status_code == 200
    assert client.delete(BASE + f"/staff/accounts/{officer_id}/grants/{granted.json()['id']}", headers=admin).status_code == 204
    assert client.get(BASE + "/staff/audit", headers=officer).status_code == 403
    issue = {"phone": "08012340004", "role": "extension", "district": "Bassa", "organization": "CI Office"}
    assert client.post(BASE + "/staff/invitations", headers=admin, json={**issue, "district": "Jos South"}).status_code == 403
    invitation = client.post(BASE + "/staff/invitations", headers=admin, json=issue)
    assert invitation.status_code == 201
    code = invitation.json()["code"]
    payload = {"phone": issue["phone"], "code": code, "fullName": "CI Invitee", "password": PASS, "acceptedPrivacy": True}
    accepted = client.post(BASE + "/auth/invitations/accept", json=payload)
    assert accepted.status_code == 200 and accepted.json()["session"]["role"] == "extension-worker"
    assert client.post(BASE + "/auth/invitations/accept", json=payload).status_code == 400
    assert db_session.scalar(select(AuditEvent).where(AuditEvent.action == "identity.permission_delegated"))
