"""Internal normalized transport target and durable, bounded dispatch processing."""
from datetime import timedelta
from hashlib import sha256
import os
from hmac import compare_digest
from typing import Annotated, Literal
from uuid import UUID

from fastapi import HTTPException, Response
from fastapi.security import HTTPAuthorizationCredentials
from pydantic import AwareDatetime, Field, SecretStr, ValidationError

from sqlalchemy import select
from app.database.session import SessionLocal
from app.ilms import gps
from app.ilms.gps_models import LocalFenceEvent, TrackerDevice, TrackerEvent
from app.ilms.gps_schemas import StrictInput, TelemetryInput
from app.ilms.hardware_api import OPEN_STATES, allows_alert, native_record, settings_for
from app.ilms.hardware_models import HardwareDispatch, HardwareReceipt
from app.ilms.hardware_transport import PermanentEventError

ATTEMPTS = 5
LEASE_SECONDS = 45
EventId = Annotated[str, Field(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9._:-]+$")]


class Envelope(StrictInput):
    device_id: UUID
    credential: SecretStr
    type: Literal["telemetry", "config_ack", "command_ack", "sms_receipt", "device_status", "local_boundary"]
    body: dict


class Receipt(StrictInput):
    event_id: EventId
    observed_at: AwareDatetime


class ConfigAck(Receipt):
    dispatch_id: UUID
    version: int = Field(gt=0, strict=True)
    success: bool = Field(strict=True)


class CommandAck(Receipt):
    dispatch_id: UUID
    success: bool = Field(strict=True)
    evidence_event_id: EventId | None = None
    restarted: bool = Field(default=False, strict=True)


class SmsReceipt(Receipt):
    message_id: EventId
    event_type: Literal["boundary_breach", "boundary_return", "low_battery", "gps_loss", "test"]
    status: Literal["queued", "submitted", "delivered", "failed"]
    recipient_last_four: str | None = Field(None, pattern=r"^[0-9]{4}$")


class DeviceStatus(Receipt):
    gps_valid: bool | None = Field(None, strict=True)
    online: bool | None = Field(None, strict=True)
    battery_percent: int | None = Field(None, ge=0, le=100, strict=True)
    battery_voltage: float | None = Field(None, gt=0, le=100, strict=True)
    wifi_rssi_dbm: int | None = Field(None, ge=-127, le=0, strict=True)
    satellite_count: int | None = Field(None, ge=0, le=255, strict=True)


class LocalBoundary(Receipt):
    fence_id: UUID
    fence_version: int = Field(ge=1, strict=True)
    transition: Literal["entry", "exit"]
    latitude: float = Field(ge=-90, le=90, strict=True)
    longitude: float = Field(ge=-180, le=180, strict=True)
    accuracy_m: float | None = Field(None, ge=0, strict=True)
    reported_distance_m: float | None = Field(None, ge=0, strict=True)
    buffered: bool = False


def authentic_device(db, envelope):
    token = envelope.credential.get_secret_value()
    if not 32 <= len(token) <= 120:
        raise PermanentEventError("invalid tracker credentials")
    d = db.scalar(select(TrackerDevice).where(TrackerDevice.id == envelope.device_id).with_for_update())
    valid = compare_digest(gps.digest(token), d.credential_digest if d and d.credential_digest else "0"*64)
    if not valid or not d or d.status != "active" or not native_record(db, d) or not gps.farm_for(db, d.farm_id).active:
        raise PermanentEventError("invalid tracker credentials")
    return d


def matching_ack(db, d, body, kind, t):
    row = db.get(HardwareDispatch, body.dispatch_id)
    if not row or row.device_id != d.id or row.type != kind or row.credential_epoch != d.credential_epoch:
        raise PermanentEventError("unknown dispatch reference")
    if row.attempts < 1 or body.observed_at < row.created_at - gps.FUTURE_SKEW:
        raise PermanentEventError("acknowledgment cannot precede dispatch")
    if kind == "config" and row.version != body.version:
        raise PermanentEventError("configuration version mismatch")
    if row.status not in OPEN_STATES or t >= row.expires_at:
        return row  # Retain the receipt, but never revive a closed or expired dispatch.
    if kind == "command" and body.success:
        if row.kind == "restart":
            if not body.restarted:
                raise PermanentEventError("no confirmed restart result")
        else:
            event = db.scalar(select(TrackerEvent).where(TrackerEvent.device_id == d.id,
                         TrackerEvent.event_id == body.evidence_event_id)) if body.evidence_event_id else None
            status = db.scalar(select(HardwareReceipt).where(HardwareReceipt.device_id == d.id,
                       HardwareReceipt.external_id == body.evidence_event_id, HardwareReceipt.type == "device_status")
                       ) if row.kind == "request_status" and body.evidence_event_id else None
            evidence = status if row.kind == "request_status" else event
            # The adapter must deliver correlated data before success ACKs. Discard premature
            # ACKs so a poison message cannot block ordered confirmed telemetry.
            if (not evidence or not row.created_at - gps.FUTURE_SKEW <= evidence.observed_at <= body.observed_at or
                (row.kind == "request_location" and
                 (event.kind != "position" or body.observed_at-event.observed_at > timedelta(minutes=2)))):
                raise PermanentEventError("no fresh correlated device result")
    row.status = "succeeded" if body.success else "failed"
    row.last_error = None if body.success else "device_rejected"
    row.acknowledged_at, row.updated_at = t, t
    if kind == "config":
        prefs = settings_for(db, d.id)
        if prefs and body.success and body.version == prefs.desired_version:
            prefs.applied_version = body.version
    return row


def notify_status_change(db, device, body, t):
    """Only fresh, ordered changes generate notifications, never unknown readings."""
    if t - body.observed_at > timedelta(minutes=15):
        return
    previous = db.scalar(select(HardwareReceipt).where(HardwareReceipt.device_id == device.id,
                 HardwareReceipt.type == "device_status", HardwareReceipt.received_at >= device.credential_epoch)
                .order_by(HardwareReceipt.observed_at.desc(), HardwareReceipt.id.desc()).limit(1))
    if not previous or previous.observed_at >= body.observed_at:
        return
    transitions = []
    if previous.result.get("gps_valid") is True and body.gps_valid is False:
        transitions.append(("gps-loss", "Collar lost its GPS fix"))
    if previous.result.get("online") is True and body.online is False:
        transitions.append(("offline", "Collar reported a lost connection"))
    if previous.result.get("online") is False and body.online is True:
        transitions.append(("reconnected", "Collar connection restored"))
    from app.ilms.comms.notifications import notify
    farm = gps.farm_for(db, device.farm_id)
    window = int(body.observed_at.timestamp()) // 600
    for kind, title in transitions:
        if allows_alert(db, device.id, kind):
            notify(db, farm.owner_id, "livestock_security", title,
                   "Review the last reported state in your tracking workspace.",
                   resource_type="tracking_device", resource_id=device.id,
                   event_key=f"collar:{device.id}:{kind}:{window}", external=False)


def exists_other_stream(db, device_id, event_id, event_type):
    if event_type != "telemetry" and db.scalar(select(TrackerEvent.id).where(
            TrackerEvent.device_id == device_id, TrackerEvent.event_id == event_id).limit(1)):
        return True
    if event_type != "local_boundary" and db.scalar(select(LocalFenceEvent.id).where(
            LocalFenceEvent.device_id == device_id, LocalFenceEvent.local_event_id == event_id).limit(1)):
        return True
    if event_type in ("telemetry", "local_boundary"):
        return bool(db.scalar(select(HardwareReceipt.id).where(
            HardwareReceipt.device_id == device_id, HardwareReceipt.external_id == event_id).limit(1)))
    return False


def _ingest(db, normalized_event):
    ev = Envelope.model_validate(normalized_event)
    d = authentic_device(db, ev)
    if ev.type == "telemetry":
        token = ev.credential.get_secret_value()
        body = TelemetryInput.model_validate(ev.body)
        if exists_other_stream(db, d.id, body.event_id, ev.type):
            raise PermanentEventError("event identity already belongs to another topic family")
        return gps.ingest(d.id, Response(), body,
                          HTTPAuthorizationCredentials(scheme="Bearer", credentials=token), db)
    t = gps.now()
    model = {"config_ack": ConfigAck, "command_ack": CommandAck,
             "sms_receipt": SmsReceipt, "device_status": DeviceStatus, "local_boundary": LocalBoundary}[ev.type]
    body = model.model_validate(ev.body)
    if exists_other_stream(db, d.id, body.event_id, ev.type):
        raise PermanentEventError("event identity already belongs to another topic family")
    if body.observed_at < t-gps.EVENT_AGE or body.observed_at > t+gps.FUTURE_SKEW:
        raise PermanentEventError("event outside allowed timestamp window")
    if d.rate_since is None or t-d.rate_since >= timedelta(minutes=1):
        d.rate_since, d.rate_hits = t, 0
    if d.rate_hits >= gps.RATE_LIMIT:
        raise RuntimeError("authenticated ingest rate budget temporarily exhausted")
    d.rate_hits += 1
    if ev.type == "local_boundary":
        from app.ilms.gps_geofence import record_local_boundary
        from app.ilms.gps_models import TrackerAssociation
        a = db.scalar(select(TrackerAssociation).where(TrackerAssociation.device_id == d.id,
            TrackerAssociation.started_at <= body.observed_at,
            (TrackerAssociation.ended_at.is_(None) | (TrackerAssociation.ended_at > body.observed_at)))
            .order_by(TrackerAssociation.started_at.desc()).limit(1))
        if not a:
            raise PermanentEventError("no authorized association for boundary event")
        out = record_local_boundary(db, d, a, local_event_id=body.event_id, fence_id=body.fence_id,
                                    fence_version=body.fence_version, transition=body.transition, latitude=body.latitude,
                                    longitude=body.longitude, accuracy_m=body.accuracy_m, observed_at=body.observed_at,
                                    received_at=t, buffered=body.buffered, reported_distance_m=body.reported_distance_m)
        db.commit()
        return out
    fingerprint = sha256(body.model_dump_json().encode()).hexdigest()
    prior = db.scalar(select(HardwareReceipt).where(HardwareReceipt.device_id == d.id, HardwareReceipt.external_id == body.event_id))
    if prior:
        if prior.type != ev.type or not compare_digest(prior.fingerprint, fingerprint):
            raise PermanentEventError("conflicting receipt identity")
        db.commit()
        return {"accepted": True, "duplicate": True}
    dispatch = None
    if ev.type == "device_status":
        notify_status_change(db, d, body, t)
    if ev.type == "sms_receipt" and body.status != "delivered":
        terminal = db.scalar(select(HardwareReceipt.id).where(
            HardwareReceipt.device_id == d.id, HardwareReceipt.type == "sms_receipt",
            HardwareReceipt.result["message_id"].astext == body.message_id,
            HardwareReceipt.result["status"].astext == "delivered").limit(1))
        if terminal:
            raise PermanentEventError("SMS status cannot regress after delivery")
    if ev.type in ("sms_receipt", "device_status"):
        result = body.model_dump(exclude={"event_id", "observed_at"}, mode="json")
    else:
        dispatch = matching_ack(db, d, body, "config" if ev.type == "config_ack" else "command", t)
        result = {"success": body.success}
        if ev.type == "config_ack":
            result["version"] = body.version
    db.add(HardwareReceipt(device_id=d.id, dispatch_id=dispatch.id if dispatch else None,
                           type=ev.type, external_id=body.event_id, fingerprint=fingerprint,
                           observed_at=body.observed_at, received_at=t, result=result))
    db.commit()
    return {"accepted": True, "duplicate": False}


def ingest(normalized_event):
    try:
        with SessionLocal() as db:
            return _ingest(db, normalized_event)
    except ValidationError:
        raise PermanentEventError("invalid normalized device event") from None
    except HTTPException as exc:
        if exc.status_code in (400, 401, 403, 404, 409, 415, 422):
            raise PermanentEventError("normalized device event rejected") from None
        raise RuntimeError("temporary ingest failure") from None


def _candidate(db, device_id, row_id):
    d = db.scalar(select(TrackerDevice).where(TrackerDevice.id == device_id).with_for_update(skip_locked=True))
    if not d:
        return None, None
    return d, db.get(HardwareDispatch, row_id)


def claim_next(device_id, row_id, publish_available):
    from app.ilms.gps_geofence import current_zone_payload
    with SessionLocal() as db:
        d, row = _candidate(db, device_id, row_id)
        t = gps.now()
        if row is None or row.status not in OPEN_STATES or (row.next_attempt_at > t and row.expires_at > t):
            return
        prefs = settings_for(db, d.id) if row.type == "config" else None
        farm = gps.farm_for(db, d.farm_id)
        if (d.status != "active" or not farm.active or d.credential_epoch != row.credential_epoch or
            farm.owner_id != row.actor_id and row.type == "command" or not native_record(db, d) or
            row.type == "config" and (not prefs or prefs.desired_version != row.version)):
            row.status, row.updated_at, row.last_error = "cancelled", t, "device_or_configuration_changed"
            db.commit()
            return
        if row.expires_at <= t:
            row.status, row.updated_at, row.last_error = "expired", t, "acknowledgment_not_received"
            db.commit()
            return
        if not publish_available:
            return
        if row.attempts >= ATTEMPTS or (row.kind == "restart" and row.attempts):
            # Never resend a restart with an ambiguous transport outcome.
            row.next_attempt_at = row.expires_at
            db.commit()
            return
        row.attempts += 1
        row.next_attempt_at = t + timedelta(seconds=LEASE_SECONDS)
        row.updated_at = t
        body = {"kind": row.kind} if row.type == "command" else {
            "version": row.version, "settings": prefs.tracking,
            "notifications": {key: value for key, value in prefs.preferences.items() if key.startswith("sms_") or key == "recipient"},
            "geofence": current_zone_payload(db, d.id),
        }
        if row.type == "config" and os.getenv("HARDWARE_SMS_ENABLED", "") != "true":
            body["notifications"] = {"sms_enabled": False}
        envelope = {"device_id": str(d.id), "type": row.type, "id": str(row.id),
                    "expires_at": row.expires_at.isoformat(), "body": body}
        attempt = row.attempts
        db.commit()
        return envelope, attempt


def record_publish(device_id, row_id, attempt, accepted):
    with SessionLocal() as db:
        d, row = _candidate(db, device_id, row_id)
        if not row or row.attempts != attempt or d.credential_epoch != row.credential_epoch:
            return
        t = gps.now()
        if accepted and row.status not in ("cancelled", "expired"):
            row.published_at = row.published_at or t
            if row.status == "queued":
                row.status = "published"
            if row.type == "config":
                prefs = settings_for(db, d.id)
                if prefs:
                    prefs.published_version = max(prefs.published_version, row.version)
        if row.status in OPEN_STATES:
            row.last_error = None if accepted else "transport_not_confirmed"
            row.next_attempt_at = min(row.expires_at, t + timedelta(seconds=30 * 2 ** (attempt-1)))
        row.updated_at = t
        db.commit()


def maintenance(publish=None):
    """Use an attempt lease; no DB transaction waits on a network call."""
    t = gps.now()
    with SessionLocal() as db:
        condition = (HardwareDispatch.next_attempt_at <= t) | (HardwareDispatch.expires_at <= t)
        if publish is None:
            condition = HardwareDispatch.expires_at <= t
        keys = db.execute(select(HardwareDispatch.device_id, HardwareDispatch.id)
                          .where(HardwareDispatch.status.in_(OPEN_STATES), condition)
                          .order_by(HardwareDispatch.next_attempt_at, HardwareDispatch.id).limit(10)).all()
    for device_id, row_id in keys:
        claimed = claim_next(device_id, row_id, publish is not None)
        if claimed and publish is not None:
            envelope, attempt = claimed
            accepted = publish(envelope) is True
            record_publish(device_id, row_id, attempt, accepted)
