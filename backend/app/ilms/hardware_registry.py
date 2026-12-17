"""Administrative onboarding and one-time farm-owner claim for native hardware."""
import re
from datetime import timedelta
from secrets import token_urlsafe
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Response
from passlib.hash import argon2
from pydantic import BaseModel, ConfigDict, Field, SecretStr
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.ilms.access import Actor, digest, get_actor, utcnow
from app.ilms.gps import authorize, cache_private, commit, device_for, farm_for, local_audit
from app.ilms.gps_models import TrackerDevice
from app.ilms.hardware_registry_models import HardwareRegistry
from app.ilms.identity_models import AuthThrottle, Profile
from app.models.user import User
from app.shared.enums import AccountStatus

router = APIRouter(prefix="/tracking", tags=["ILMS hardware registry"])
TTL = timedelta(days=7)
LOCK = timedelta(minutes=15)
MAX_CODE_ATTEMPTS = 5
MAX_OWNER_ATTEMPTS = 20
claim_hasher = argon2.using(type="ID", time_cost=3, memory_cost=65536, parallelism=2)


class HardwareSetup(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    hardware_uid: str = Field(min_length=2, max_length=120, pattern=r"^[A-Za-z0-9][A-Za-z0-9._:-]*$")
    display_name: str = Field(min_length=2, max_length=120)
    model: str | None = Field(default=None, min_length=1, max_length=120)
    hardware_version: str | None = Field(default=None, min_length=1, max_length=64)
    firmware_version: str | None = Field(default=None, min_length=1, max_length=64)
    mqtt_identity: str | None = Field(default=None, min_length=1, max_length=120, pattern=r"^[A-Za-z0-9][A-Za-z0-9._:-]*$")


class ClaimInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    registration_code: SecretStr
    claim_secret: SecretStr


def unavailable() -> HTTPException:
    return HTTPException(404, "Tracking resource unavailable")


def invalid_claim() -> HTTPException:
    return HTTPException(400, "The device claim is unavailable or the credentials are invalid.")


def active_livestock_owner(db: Session, farm) -> bool:
    if not (farm.active and farm.farm_type == "livestock"):
        return False
    return db.scalar(select(User.id).join(Profile, Profile.user_id == User.id).where(
        User.id == farm.owner_id, User.status == AccountStatus.ACTIVE,
        Profile.role == "farmer", Profile.onboarding_complete.is_(True),
    )) is not None


def scoped_provisioning(db: Session, actor: Actor, device_id: UUID, *, allow_suspended: bool = False):
    # Acquire the farm before the device to match the normal association order.
    farm_id = db.scalar(select(TrackerDevice.farm_id).where(TrackerDevice.id == device_id))
    if not farm_id:
        raise unavailable()
    farm = farm_for(db, farm_id, lock=True)
    authorize(db, actor, farm, administration=True)
    device = device_for(db, device_id, lock=True)
    if device.farm_id != farm.id or not active_livestock_owner(db, farm):
        raise unavailable()
    allowed = {"pending", "suspended"} if allow_suspended else {"pending"}
    if device.status not in allowed or device.credential_digest is None:
        raise HTTPException(409, "Native setup requires a pending tracker with a current ingest credential.")
    return farm, device


def issue(row: HardwareRegistry) -> dict:
    now = utcnow()
    code, secret = token_urlsafe(18), token_urlsafe(32)
    row.registration_code_digest = digest("hardware-registration", code)
    row.claim_secret_hash = claim_hasher.hash(secret)
    row.claim_issued_at, row.claim_expires_at = now, now + TTL
    row.claim_attempts, row.claim_locked_until, row.updated_at = 0, None, now
    return {"device_id": row.device_id, "registration_code": code, "claim_secret": secret,
            "expires_at": row.claim_expires_at}


@router.post("/devices/{device_id}/hardware", status_code=201)
def provision_hardware(device_id: UUID, body: HardwareSetup, response: Response,
                       actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    farm, device = scoped_provisioning(db, actor, device_id)
    if db.get(HardwareRegistry, device.id):
        raise HTTPException(409, "This tracker already has a native hardware registration.")
    at = utcnow()
    row = HardwareRegistry(device_id=device.id, intended_owner_id=farm.owner_id, provisioned_by=actor.user_id,
                           provisioned_at=at, **body.model_dump())
    db.add(row)
    result = issue(row)
    local_audit(db, actor, "tracker_device", device.id, "native_registered", at)
    commit(db)
    cache_private(response)
    return result


@router.post("/devices/{device_id}/hardware/claim-credential")
def rotate_claim(device_id: UUID, response: Response,
                 actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    farm, device = scoped_provisioning(db, actor, device_id, allow_suspended=True)
    row = db.get(HardwareRegistry, device.id, with_for_update=True)
    if not row or row.intended_owner_id != farm.owner_id:
        raise unavailable()
    if row.claimed_at is not None:
        raise HTTPException(409, "Claimed hardware cannot issue another claim credential.")
    result = issue(row)
    # Explicit administrative reissue can reopen a suspended unclaimed tracker
    # for its same owner without bypassing the separate activation gate.
    device.status = "pending"
    local_audit(db, actor, "tracker_device", device.id, "claim_rotated", utcnow())
    commit(db)
    cache_private(response)
    return result


def owner_budget(db: Session, actor: Actor) -> None:
    """Limit guesses even when the submitted registration code doesn't exist."""
    now = utcnow()
    key = digest("hardware-claim-owner-limit", str(actor.user_id))
    db.execute(insert(AuthThrottle).values(key=key, window_started=now, attempts=0).on_conflict_do_nothing())
    bucket = db.scalar(select(AuthThrottle).where(AuthThrottle.key == key).with_for_update())
    if now - bucket.window_started >= LOCK:
        bucket.window_started, bucket.attempts = now, 0
    if bucket.attempts >= MAX_OWNER_ATTEMPTS:
        raise HTTPException(429, "Too many device claim attempts. Try again later.", headers={"Retry-After": "900"})
    bucket.attempts += 1
    db.commit()


@router.post("/farms/{farm_id}/claim")
def claim_device(farm_id: UUID, body: ClaimInput, response: Response,
                 actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    code, secret = body.registration_code.get_secret_value().strip(), body.claim_secret.get_secret_value()
    farm = farm_for(db, farm_id)
    authorize(db, actor, farm, owner_only=True)
    if not active_livestock_owner(db, farm):
        raise unavailable()
    owner_budget(db, actor)
    if not re.fullmatch(r"[A-Za-z0-9_-]{24}", code) or not re.fullmatch(r"[A-Za-z0-9_-]{43}", secret):
        raise invalid_claim()

    # Take all mutation locks in the same order used by provisioning.
    farm = farm_for(db, farm_id, lock=True)
    authorize(db, actor, farm, owner_only=True)
    if not active_livestock_owner(db, farm):
        raise unavailable()
    code_key = digest("hardware-registration", code)
    device_id = db.scalar(select(TrackerDevice.id).join(HardwareRegistry, HardwareRegistry.device_id == TrackerDevice.id)
                          .where(TrackerDevice.farm_id == farm.id, HardwareRegistry.registration_code_digest == code_key,
                                 HardwareRegistry.intended_owner_id == actor.user_id))
    if not device_id:
        raise invalid_claim()
    device = device_for(db, device_id, lock=True)
    row = db.get(HardwareRegistry, device.id, with_for_update=True, populate_existing=True)
    now = utcnow()
    if (not row or device.farm_id != farm.id or row.intended_owner_id != actor.user_id
        or device.status != "pending" or not device.credential_digest or row.claimed_at is not None
        or row.registration_code_digest != code_key or row.claim_expires_at <= now or not row.claim_secret_hash):
        raise invalid_claim()
    if row.claim_locked_until and row.claim_locked_until > now:
        raise HTTPException(429, "This device claim is temporarily locked. Try again later.", headers={"Retry-After": "900"})
    if row.claim_locked_until:
        row.claim_attempts, row.claim_locked_until = 0, None

    if not claim_hasher.verify(secret, row.claim_secret_hash):
        row.claim_attempts += 1
        row.updated_at = now
        if row.claim_attempts >= MAX_CODE_ATTEMPTS:
            row.claim_locked_until = now + LOCK
            local_audit(db, actor, "tracker_device", device.id, "claim_locked", now)
        commit(db)
        raise invalid_claim()

    row.claimed_at, row.claimed_by = now, actor.user_id
    row.registration_code_digest, row.claim_secret_hash = None, None
    row.claim_attempts, row.claim_locked_until, row.updated_at = 0, None, now
    local_audit(db, actor, "tracker_device", device.id, "native_claimed", now)
    commit(db)
    cache_private(response)
    return {"device_id": device.id}
