"""Passively inspect disposable queues and synthetic tracker pairings only."""
from datetime import datetime, timedelta, timezone
import json

from sqlalchemy import text

from app.ilms.comms.notifications import notify
from app.ilms.gps_models import TrackerAssociation, TrackerDevice, TrackerEvent
from app.ilms.tracker_status import position_counts
from app.scripts import ilms_operations_status as operations
from tests_ilms.dashboard_fixture import farm, person


def test_operation_counts_never_emit_recipient_or_config(monkeypatch, db_session, capsys):
    monkeypatch.setenv("ILMS_RESET_SMS_URL", "https://recovery.invalid/submit")
    monkeypatch.setenv("ILMS_RESET_SMS_TOKEN", "ci-private")
    monkeypatch.delenv("ILMS_NOTIFICATION_SMS_ENABLED", raising=False)
    monkeypatch.delenv("ILMS_STORAGE_PROVIDER", raising=False)
    user = person(db_session, "08098260111", "farmer", "Mangu", "Private account")
    db_session.execute(text("""INSERT INTO ilms_notification_preferences(user_id,kind,channel,enabled)
                             VALUES(:id,'*','sms',true)"""), {"id":user.id})
    notify(db_session, user.id, "message", "Confidential contents")
    db_session.commit()
    assert operations.main() == 0
    output = capsys.readouterr().out
    assert all(value not in output for value in (str(user.id), user.phone, "Confidential", "ci-private", "recovery.invalid"))
    data = json.loads(output)
    assert data["configured_not_probed"] == {"recovery_sms": True, "notification_sms": False, "private_storage": False}
    assert data["delivery"]["sms"]["due"] == 1 and data["delivery"]["sms"]["oldest_due_seconds"] >= 0
    assert db_session.scalar(text("SELECT attempts FROM ilms_delivery_outbox")) == 0
    db_session.execute(text("UPDATE ilms_delivery_outbox SET status='failed'"))
    assert operations.status(db_session)["delivery"]["sms"] == {"due":0, "failed":1, "oldest_due_seconds":None}


def test_failure_output_is_sanitized(monkeypatch, capsys):
    def unavailable(db):
        raise RuntimeError("sensitive database details")
    monkeypatch.setattr(operations, "status", unavailable)
    assert operations.main() == 2
    capture = capsys.readouterr()
    assert json.loads(capture.out) == {"status": "unavailable"} and not capture.err


def test_position_age_uses_current_association_only(db_session):
    user = person(db_session, "08098260112", "farmer", "Mangu", "CI tracker")
    holding = farm(db_session, user.id, "CI tracker farm", "Mangu")
    at = datetime.now(timezone.utc)
    for i, age in enumerate((20, 800, 100, 60)):
        device = TrackerDevice(farm_id=holding.id, serial=f"CI device {i}", status="active", capabilities=["coordinates"],
                               stale_after_seconds=300 if i != 2 else None, credential_epoch=at, created_at=at)
        db_session.add(device)
        db_session.flush()
        pair = TrackerAssociation(farm_id=holding.id, device_id=device.id, site_name="CI site", assigned_by=user.id,
                                  started_at=at-timedelta(days=1), ended_at=at if i == 3 else None)
        db_session.add(pair)
        db_session.flush()
        db_session.add(TrackerEvent(device_id=device.id, association_id=pair.id, event_id=str(i), payload_digest="a" * 64,
                                    kind="position", observed_at=at-timedelta(seconds=age), received_at=at,
                                    latitude=0, longitude=0))
    db_session.flush()
    assert position_counts(db_session) == {"total":4, "recent":1, "stale":1, "unclassified":2}
