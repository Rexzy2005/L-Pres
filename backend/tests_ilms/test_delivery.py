"""CI-only PostgreSQL tests. Replace HTTPS before exercising the worker."""
import json
from datetime import datetime, timezone
from unittest.mock import Mock
from uuid import uuid4

import pytest
from sqlalchemy import text

from app.ilms.access import Actor, get_actor
from app.ilms.comms import delivery
from app.ilms.comms.notifications import MAX_ATTEMPTS, notify
from app.ilms.identity_models import Profile
from app.scripts.deliver_ilms_notifications import main


@pytest.fixture(autouse=True)
def transport(monkeypatch):
    connection = Mock()
    monkeypatch.setattr(delivery, "HTTPSConnection", connection)
    monkeypatch.setenv("ILMS_NOTIFICATION_SMS_ENABLED", "1")
    monkeypatch.setenv("ILMS_NOTIFICATION_SMS_URL", "https://sms.invalid/submit")
    monkeypatch.setenv("ILMS_NOTIFICATION_SMS_TOKEN", "test-only")
    return connection


@pytest.fixture
def queued(db_session):
    user = uuid4()
    db_session.execute(text("""
        INSERT INTO users(id,full_name,phone,hashed_password,role,status,created_at,updated_at)
        VALUES(:id,'Test User','08011111008','unused','farmer','active',now(),now())
    """), {"id": user})
    now = datetime.now(timezone.utc)
    db_session.add(Profile(user_id=user, role="farmer", privacy_accepted_at=now, phone_verified_at=now))
    db_session.flush()
    db_session.execute(text("""
        INSERT INTO ilms_notification_preferences(user_id,kind,channel,enabled)
        VALUES(:id,'*','sms',true)
    """), {"id": user})
    notify(db_session, user, "message", "Private title", "Private content")
    db_session.commit()
    return user


def job(db):
    return db.execute(text("SELECT * FROM ilms_delivery_outbox")).mappings().one()


def test_disabled_and_cli_guards(monkeypatch, queued, db_session, transport):
    for args in ([], ["--send", "--limit", "101"], ["--send", "--limit", "0"]):
        with pytest.raises(SystemExit):
            main(args)
    monkeypatch.delenv("ILMS_NOTIFICATION_SMS_ENABLED")
    assert main(["--send"]) == 2
    monkeypatch.setenv("ILMS_NOTIFICATION_SMS_ENABLED", "1")
    for url in ("http://sms.invalid", "https://user@sms.invalid", "https://sms.invalid/?query"):
        monkeypatch.setenv("ILMS_NOTIFICATION_SMS_URL", url)
        assert main(["--send"]) == 2
    assert job(db_session)["attempts"] == 0
    transport.assert_not_called()


def test_actor_availability(client, queued, db_session, monkeypatch, transport):
    monkeypatch.setitem(client.app.dependency_overrides, get_actor,
                        lambda: Actor(user_id=queued, role="farmer", district=None))
    path = "/api/v1/ilms/notifications/preferences"
    defaults = {"in_app": True, "sms": False, "email": False, "push": False}
    assert client.get(path).json() == {
        "items": [{"kind": "*", "channel": "sms", "enabled": True}],
        "defaults": defaults, "available": {**defaults, "sms": True},
    }
    db_session.execute(text("UPDATE ilms_profiles SET phone_verified_at=NULL, verified_at=now()"))
    db_session.commit()
    assert client.get(path).json()["available"] == defaults
    transport.assert_not_called()


@pytest.mark.parametrize("change", [
    "UPDATE ilms_profiles SET phone_verified_at=NULL",
    "UPDATE ilms_notification_preferences SET enabled=false",
    "UPDATE ilms_profiles SET notification_preferences=jsonb_build_object('messages',false)",
])
def test_recheck_before_submission(queued, db_session, transport, change):
    db_session.execute(text(change))
    db_session.commit()
    assert main(["--send"]) == 0
    assert job(db_session)["status"] == "suppressed"
    transport.assert_not_called()


def test_retry_acceptance_and_privacy(queued, db_session, transport, capsys):
    conn = transport.return_value
    conn.getresponse.side_effect = TimeoutError("private gateway details")
    assert main(["--send"]) == 0
    first = job(db_session)
    assert first["status"] == "retry" and first["last_error"] == "submission_failed"
    assert first["provider_reference"] is None
    assert main(["--send"]) == 0
    assert conn.request.call_count == 1
    db_session.execute(text("UPDATE ilms_delivery_outbox SET next_attempt_at=now()"))
    db_session.commit()
    reference = str(uuid4())
    conn.getresponse.side_effect = None
    response = conn.getresponse.return_value
    response.status = 202
    response.read.return_value = json.dumps({"accepted": True, "reference": reference}).encode()
    assert main(["--send", "--limit", "1"]) == 0
    final = job(db_session)
    assert final["status"] == "accepted" and final["provider_reference"] == reference
    assert final["last_error"] is None and final["attempts"] == 2
    assert conn.request.call_count == 2
    for call in conn.request.call_args_list:
        assert call.args == ("POST", "/submit")
        assert call.kwargs["headers"]["Idempotency-Key"] == str(first["id"])
        assert json.loads(call.kwargs["body"]) == {"to": "+2348011111008", "template": "workspace_update"}
    output = capsys.readouterr()
    for secret in ("8011111008", "test-only", "private gateway details", reference):
        assert secret not in output.out + output.err


def test_invalid_receipts_exhaust_attempts(queued, db_session, transport):
    response = transport.return_value.getresponse.return_value
    response.status = 202
    response.read.return_value = b'{"accepted":true,"reference":"private details"}'
    for _ in range(MAX_ATTEMPTS):
        db_session.execute(text("UPDATE ilms_delivery_outbox SET next_attempt_at=now()"))
        db_session.commit()
        assert main(["--send"]) == 0
    assert main(["--send"]) == 0
    final = job(db_session)
    assert final["status"] == "failed" and final["provider_reference"] is None
    assert final["attempts"] == MAX_ATTEMPTS == transport.call_count
