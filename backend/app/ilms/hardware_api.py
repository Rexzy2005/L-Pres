"""Owner controls and operational state for existing ILMS trackers."""
import os
from datetime import timedelta
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import Field, model_validator
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.ilms.access import Actor, get_actor
from app.ilms.gps import (LIMIT, authorize, cache_private, commit, current_association, device_for,
                          farm_for, latest_event, local_audit, now)
from app.ilms.gps_models import TrackerSignal
from app.ilms.gps_schemas import StrictInput
from app.ilms.hardware_models import HardwareAlertRead, HardwareDispatch, HardwareReceipt, NativeSettings
from app.ilms.hardware_registry_models import HardwareRegistry
from app.ilms.hardware_transport import OUT_NAMES, TransportConfigurationError, topic_settings

router = APIRouter(prefix="/tracking", tags=["ILMS native collar controls"])
OPEN_STATES = ("queued", "published")
PHONE_PATTERN = r"^\+[1-9][0-9]{6,14}$"
PREFERENCES_DEFAULT = {
    "in_app_enabled": True, "sms_enabled": False, "recipient": None,
    "sms_on_breach": True, "sms_on_return": False, "sms_on_low_battery": True, "sms_on_gps_loss": False,
    "in_app_on_breach": True, "in_app_on_return": False, "in_app_on_low_battery": True,
    "in_app_on_offline": True, "in_app_on_reconnect": False, "in_app_on_gps_loss": True,
    "sms_retry_limit": 0, "sms_retry_interval_seconds": 60, "sms_daily_limit": 5,
}


class SettingsInput(StrictInput):
    reporting_interval_seconds: int = Field(ge=10, le=86400, strict=True)
    heartbeat_interval_seconds: int = Field(ge=10, le=86400, strict=True)


class PreferencesInput(StrictInput):
    in_app_enabled: bool = True
    sms_enabled: bool = False
    recipient: str | None = Field(default=None, pattern=PHONE_PATTERN)
    sms_on_breach: bool = True
    sms_on_return: bool = False
    sms_on_low_battery: bool = True
    sms_on_gps_loss: bool = False
    in_app_on_breach: bool = True
    in_app_on_return: bool = False
    in_app_on_low_battery: bool = True
    in_app_on_offline: bool = True
    in_app_on_reconnect: bool = False
    in_app_on_gps_loss: bool = True
    sms_retry_limit: int = Field(default=0, ge=0, le=5, strict=True)
    sms_retry_interval_seconds: int = Field(default=60, ge=30, le=3600, strict=True)
    sms_daily_limit: int = Field(default=5, ge=1, le=100, strict=True)

    @model_validator(mode="after")
    def check_recipient(self):
        if self.sms_enabled and not self.recipient:
            raise ValueError("An international-format recipient is required to enable collar SMS")
        return self


class CommandInput(StrictInput):
    kind: Literal["request_location", "request_status", "restart"]


class MarkRead(StrictInput):
    read: Literal[True]


def enabled_topics():
    # The API does not receive broker credentials. This only describes the
    # configured protocol; it is never presented as broker connectivity.
    if os.getenv("HARDWARE_INTEGRATION_ENABLED", "").lower() != "true" or os.getenv("HARDWARE_TRANSPORT", "mqtt") != "mqtt":
        return {}
    try:
        contract, codec, topics = topic_settings(os.environ)
        return topics if contract and codec else {}
    except TransportConfigurationError:
        return {}


def caller_device(db, actor, device_id, response, *, write=False):
    cache_private(response)
    d = device_for(db, device_id, lock=write)
    farm = farm_for(db, d.farm_id)
    if not farm.active:
        raise HTTPException(404, "Tracking resource unavailable")
    authorize(db, actor, farm, owner_only=True)
    return d


def native_record(db, d):
    r = db.get(HardwareRegistry, d.id)
    if not r or not r.claimed_at:
        return None
    return r if r.claimed_by == farm_for(db, d.farm_id).owner_id else None


def native_ready(db, d):
    if d.status != "active" or not native_record(db, d):
        raise HTTPException(409, "Activate a claimed collar first")


def settings_for(db, device_id, *, create=False):
    row = db.get(NativeSettings, device_id)
    if row is None and create:
        row = NativeSettings(device_id=device_id)
        db.add(row)
        db.flush()
    return row



def allows_alert(db, device_id, kind):
    key = {"safe-zone-exit": "in_app_on_breach", "boundary-exit": "in_app_on_breach",
           "safe-zone-entry": "in_app_on_return", "battery-low": "in_app_on_low_battery",
           "offline": "in_app_on_offline", "reconnected": "in_app_on_reconnect",
           "gps-loss": "in_app_on_gps_loss"}.get(kind)
    row = settings_for(db, device_id)
    preferences = {**PREFERENCES_DEFAULT, **(row.preferences if row else {})}
    return preferences["in_app_enabled"] and (key is None or preferences[key])


def queue_config(db, d, row, actor):
    t = now()
    row.desired_version += 1
    db.execute(update(HardwareDispatch).where(HardwareDispatch.device_id == d.id, HardwareDispatch.type == "config",
                                            HardwareDispatch.status.in_(OPEN_STATES))
               .values(status="cancelled", updated_at=t, last_error="superseded"))
    db.add(HardwareDispatch(device_id=d.id, actor_id=actor.user_id, credential_epoch=d.credential_epoch,
                            type="config", kind="configuration", version=row.desired_version,
                            next_attempt_at=t, created_at=t, updated_at=t, expires_at=t + timedelta(days=1)))
    local_audit(db, actor, "tracker_device", d.id, "configuration_queued", t)


def queue_geofence_config(db, device, actor):
    if device.status == "active" and native_record(db, device):
        queue_config(db, device, settings_for(db, device.id, create=True), actor)


def settings_view(db, d, row):
    latest = db.scalar(select(HardwareDispatch).where(HardwareDispatch.device_id == d.id, HardwareDispatch.type == "config",
                HardwareDispatch.version == row.desired_version)) if row and row.desired_version else None
    return {
        "reporting_interval_seconds": None, "heartbeat_interval_seconds": None,
        **(row.tracking if row else {}),
        "version": row.desired_version if row else 0, "published_version": row.published_version if row else 0,
        "applied_version": row.applied_version if row else 0,
        "status": latest.status if latest else "not_configured",
        "last_error": latest.last_error if latest else None,
    }


@router.get("/devices/{device_id}/hardware")
def get_hardware(device_id: UUID, response: Response, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = caller_device(db, actor, device_id, response)
    r = native_record(db, d)
    a = current_association(db, d.id)
    recent = latest_event(db, d.id, a.id) if a else None
    pos = latest_event(db, d.id, a.id, kinds=("position",)) if a else None
    bat = latest_event(db, d.id, a.id, battery=True) if a and "battery" in d.capabilities else None
    status = db.scalar(select(HardwareReceipt).where(HardwareReceipt.device_id == d.id,
                       HardwareReceipt.type == "device_status").order_by(
                       HardwareReceipt.observed_at.desc(), HardwareReceipt.id.desc()).limit(1))
    use_status = bool(status and (not recent or status.observed_at >= recent.observed_at))
    details = status.result if use_status else {}
    last_seen = status.observed_at if use_status else recent.observed_at if recent else None
    reported_battery = details.get("battery_percent")
    row = settings_for(db, d.id)
    # Desired settings do not change health interpretation until the collar acknowledges.
    stale = d.stale_after_seconds
    t = now()
    if d.status != "active":
        conn = "disabled"
    elif not last_seen:
        conn = "never_connected"
    elif ((not use_status and recent and recent.kind == "offline") or details.get("online") is False
          or (stale and t - last_seen > timedelta(seconds=stale))):
        conn = "offline"
    elif details.get("gps_valid") is False or not pos:
        conn = "acquiring_gps"
    elif not stale or t - pos.observed_at > timedelta(seconds=stale):
        conn = "stale_location"
    else:
        conn = "online"
    topics = enabled_topics() if r and d.status == "active" else {}
    enabled = bool(topics)
    commands = OUT_NAMES["command"] in topics
    configuration = OUT_NAMES["config"] in topics
    return {"connection_status": conn, "last_seen_at": last_seen,
            "last_fix_at": pos.observed_at if pos else None,
            "gps_valid": details.get("gps_valid") if use_status else True if conn == "online" else None,
            "battery_percent": reported_battery if reported_battery is not None else bat.battery if bat else None,
            "battery_voltage": details.get("battery_voltage"), "wifi_rssi_dbm": details.get("wifi_rssi_dbm"),
            "satellite_count": details.get("satellite_count"),
            "transport_status": "configured" if enabled else "not_configured",
            "commands_enabled": commands, "settings_enabled": configuration,
            "sms_supported": configuration and os.getenv("HARDWARE_SMS_ENABLED", "") == "true",
            "display_name": r.display_name if r else None,
            "firmware_version": r.firmware_version if r else None,
            "configuration": settings_view(db, d, row)}


@router.get("/devices/{device_id}/settings")
def get_settings(device_id: UUID, response: Response, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = caller_device(db, actor, device_id, response)
    return settings_view(db, d, settings_for(db, d.id))


@router.put("/devices/{device_id}/settings")
def put_settings(device_id: UUID, body: SettingsInput, response: Response,
                 actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = caller_device(db, actor, device_id, response, write=True)
    native_ready(db, d)
    row = settings_for(db, d.id, create=True)
    if row.tracking != body.model_dump():
        row.tracking = body.model_dump()
        queue_config(db, d, row, actor)
    commit(db)
    return settings_view(db, d, row)


@router.get("/devices/{device_id}/notification-preferences")
def get_preferences(device_id: UUID, response: Response, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = caller_device(db, actor, device_id, response)
    row = settings_for(db, d.id)
    return {**PREFERENCES_DEFAULT, **(row.preferences if row else {})}


@router.put("/devices/{device_id}/notification-preferences")
def put_preferences(device_id: UUID, body: PreferencesInput, response: Response,
                    actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = caller_device(db, actor, device_id, response, write=True)
    native_ready(db, d)
    row = settings_for(db, d.id, create=True)
    preferences = {**PREFERENCES_DEFAULT, **row.preferences, **body.model_dump(exclude_unset=True)}
    try:
        PreferencesInput.model_validate(preferences)
    except ValueError:
        raise HTTPException(422, "Add a valid recipient before enabling collar SMS") from None
    if preferences["sms_enabled"] and os.getenv("HARDWARE_SMS_ENABLED", "") != "true":
        raise HTTPException(409, "Collar SMS is not enabled in this deployment")
    if preferences != {**PREFERENCES_DEFAULT, **row.preferences}:
        row.preferences = preferences
        queue_config(db, d, row, actor)
    commit(db)
    return preferences


def command_view(row):
    return {"id": row.id, "kind": row.kind, "status": row.status,
            "created_at": row.created_at, "updated_at": row.updated_at, "expires_at": row.expires_at,
            "published_at": row.published_at, "acknowledged_at": row.acknowledged_at, "last_error": row.last_error}


def paged_uuid(db, model, query, limit, before, time_col):
    if before:
        cursor = db.scalar(query.where(model.id == before))
        if cursor is None:
            raise HTTPException(404, "Tracking resource unavailable")
        value = getattr(cursor, time_col.key)
        query = query.where((time_col < value) | ((time_col == value) & (model.id < before)))
    rows = list(db.scalars(query.order_by(time_col.desc(), model.id.desc()).limit(limit + 1)))
    return rows[:limit], rows[limit-1].id if len(rows) > limit else None


@router.get("/devices/{device_id}/commands")
def get_commands(device_id: UUID, response: Response, limit: LIMIT = 25, before: UUID | None = None,
                 actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = caller_device(db, actor, device_id, response)
    q = select(HardwareDispatch).where(HardwareDispatch.device_id == d.id, HardwareDispatch.type == "command",
                                      HardwareDispatch.actor_id == actor.user_id)
    rows, cursor = paged_uuid(db, HardwareDispatch, q, limit, before, HardwareDispatch.created_at)
    return {"items": [command_view(r) for r in rows], "next_before": cursor}


@router.post("/devices/{device_id}/commands", status_code=202)
def post_command(device_id: UUID, body: CommandInput, response: Response,
                 actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = caller_device(db, actor, device_id, response, write=True)
    native_ready(db, d)
    if OUT_NAMES["command"] not in enabled_topics():
        raise HTTPException(503, "Collar commands are not configured")
    if body.kind == "request_location" and "coordinates" not in d.capabilities:
        raise HTTPException(422, "This collar does not report locations")
    t = now()
    last = db.scalar(select(HardwareDispatch).where(HardwareDispatch.device_id == d.id,
        HardwareDispatch.type == "command", HardwareDispatch.kind == body.kind,
        HardwareDispatch.created_at > t - timedelta(seconds=300 if body.kind == "restart" else 30)).limit(1))
    if last:
        raise HTTPException(429, "Wait before requesting this command again")
    row = HardwareDispatch(device_id=d.id, actor_id=actor.user_id, credential_epoch=d.credential_epoch,
                           type="command", kind=body.kind, next_attempt_at=t, created_at=t,
                           updated_at=t, expires_at=t+timedelta(minutes=3))
    db.add(row)
    local_audit(db, actor, "tracker_device", d.id, "command_" + body.kind, t)
    commit(db)
    return command_view(row)


@router.get("/devices/{device_id}/alerts")
def get_alerts(device_id: UUID, response: Response, limit: LIMIT = 25, before: int | None = Query(None, ge=1),
               actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = caller_device(db, actor, device_id, response)
    read = HardwareAlertRead
    q = select(TrackerSignal, read.read_at).outerjoin(read, (read.signal_id == TrackerSignal.id) & (read.user_id == actor.user_id))
    q = q.where(TrackerSignal.device_id == d.id)
    if before:
        q = q.where(TrackerSignal.id < before)
    rows = db.execute(q.order_by(TrackerSignal.id.desc()).limit(limit+1)).all()
    return {"items": [{"id": s.id, "kind": s.kind, "created_at": s.occurred_at, "read_at": r} for s, r in rows[:limit]],
            "next_before": rows[limit-1][0].id if len(rows) > limit else None}


@router.patch("/devices/{device_id}/alerts/{alert_id}")
def mark_read(device_id: UUID, alert_id: int, body: MarkRead, response: Response,
              actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = caller_device(db, actor, device_id, response)
    signal = db.get(TrackerSignal, alert_id)
    if not signal or signal.device_id != d.id:
        raise HTTPException(404, "Tracking resource unavailable")
    db.execute(insert(HardwareAlertRead).values(signal_id=alert_id, user_id=actor.user_id, read_at=now())
               .on_conflict_do_nothing(index_elements=["signal_id", "user_id"]))
    commit(db)
    return {"id": signal.id, "read_at": db.get(HardwareAlertRead, (alert_id, actor.user_id)).read_at}


@router.get("/devices/{device_id}/sms-deliveries")
def get_sms(device_id: UUID, response: Response, limit: LIMIT = 25, before: UUID | None = None,
            actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = caller_device(db, actor, device_id, response)
    # Only the latest report per modem message is returned; immutable delivery history remains in receipts.
    newer = HardwareReceipt.__table__.alias("newer")
    query = select(HardwareReceipt).where(HardwareReceipt.device_id == d.id, HardwareReceipt.type == "sms_receipt",
        ~select(newer.c.id).where(newer.c.device_id == d.id, newer.c.type == "sms_receipt",
            newer.c.result["message_id"].astext == HardwareReceipt.result["message_id"].astext,
            (newer.c.observed_at > HardwareReceipt.observed_at) |
            ((newer.c.observed_at == HardwareReceipt.observed_at) & (newer.c.id > HardwareReceipt.id))).exists())
    rows, cursor = paged_uuid(db, HardwareReceipt, query, limit, before, HardwareReceipt.observed_at)
    return {"items": [{"id": r.id, "last_reported_at": r.observed_at,
                        **{key: r.result.get(key) for key in ("event_type", "status", "recipient_last_four")}}
                       for r in rows], "next_before": cursor}
