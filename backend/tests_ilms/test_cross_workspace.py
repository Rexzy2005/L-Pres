"""Exercise real sessions across registered farm, health, extension and comms."""

from datetime import datetime, timedelta, timezone
from uuid import uuid4

from app.core.security import get_password_hash
from app.ilms.identity_models import Profile
from app.models.user import User

ROOT = "/api/v1/ilms"
PASSWORD = "isolated-workflow-fixture"


def test_case_handoff_and_notifications_use_real_actor_sessions(client, db_session):
    def call(method, path, expected, token=None, body=None):
        arguments = {} if body is None else {"json": body}
        if token:
            arguments["headers"] = {"Authorization": f"Bearer {token}"}
        response = client.request(method, ROOT + path, **arguments)
        assert response.status_code == expected, response.text
        assert "no-store" in response.headers.get("Cache-Control", "")
        return response.json() if response.content else None

    def login(phone):
        return call("POST", "/auth/login", 200, body={"phone": phone, "password": PASSWORD})["accessToken"]

    def staff(phone, role, district):
        user = User(id=uuid4(),full_name="CI staff fixture",phone=phone,hashed_password=get_password_hash(PASSWORD))
        db_session.add(user)
        db_session.flush()
        db_session.add(Profile(user_id=user.id,role=role,district=district,onboarding_complete=True,
                               privacy_accepted_at=datetime.now(timezone.utc)))
        db_session.commit()
        return user.id, login(phone)

    farmer_phone = "08000030101"
    call("POST", "/auth/register", 202, body={"phone": farmer_phone, "password": PASSWORD,
         "role": "farmer", "fullName": "CI farm operator", "acceptedPrivacy": True})
    farmer = login(farmer_phone)
    call("PUT", "/profile/onboarding", 200, farmer, {"farmName": "CI Farm", "lga": "Bassa",
                                                     "community": "CI village", "species": ["cattle"]})
    farm = call("POST", "/farms", 201, farmer, {"name": "CI Farm", "district": "Bassa",
                                               "community": "CI village", "species": ["cattle"]})
    animal = call("POST", f"/farms/{farm['id']}/animals", 201, farmer,
                  {"name": "CI group", "kind": "group", "count": 3, "species": "cattle",
                   "idempotency_key": "cross-workspace-group"})
    _, officer = staff("08000030102", "health", "Bassa")
    extension_id, extension = staff("08000030103", "extension", "Bassa")
    _, outsider = staff("08000030104", "health", "Jos North")
    case = call("POST", "/health/reports", 201, farmer, {
        "animal_id": animal["id"], "symptoms": "Synthetic observation for CI",
        "affected_count": 1, "onset_at": (datetime.now(timezone.utc) - timedelta(hours=1)).isoformat(),
    })
    path = f"/health/cases/{case['id']}"
    assert any(n["resource_id"] == case["id"] for n in call("GET", "/notifications", 200, officer)["items"])
    call("GET", path, 404, outsider)
    call("GET", path, 404, extension)
    call("POST", path + "/actions", 200, officer, {"action": "review"})
    call("POST", path + "/actions", 200, officer, {"action": "refer", "assignee_id": str(extension_id),
                                                 "note": "Arrange an authorized synthetic field review."})
    call("GET", path, 200, extension)
    call("POST", path + "/actions", 200, extension, {"action": "field_observation", "note": "Synthetic follow-up."})
    thread = call("POST", "/conversations", 200, extension, {"context_type": "health_case", "context_id": case["id"]})
    call("POST", f"/conversations/{thread['id']}/messages", 201, extension, {"body": "Follow-up recorded for review."})
    assert call("GET", f"/conversations/{thread['id']}/messages", 200, farmer)["items"][0]["body"] == "Follow-up recorded for review."
    call("GET", f"/conversations/{thread['id']}/messages", 404, outsider)
    resolved = call("POST", path + "/actions", 200, officer, {"action": "resolve", "note": "CI review complete."})
    assert resolved["status"] == "resolved"
    assert resolved["clinical_status"] == "not_evaluated"
    assert any(n["resource_id"] == case["id"] for n in call("GET", "/notifications", 200, farmer)["items"])
