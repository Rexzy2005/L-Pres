"""HTTP contracts for ILMS identity, profile, recovery and institutional access."""
import re
import secrets
from datetime import datetime, timedelta
from functools import lru_cache
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, SecretStr, ValidationError
from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.security import get_password_hash, verify_password
from app.database.session import get_db
from app.ilms.access import (
    DISTRICTS, ILMS_PERMISSIONS, PUBLIC_ROLES, ROLE_PERMISSIONS, STAFF_ROLES,
    Actor, audit, digest, get_actor, require_permission, unauthorized, utcnow,
)
from app.ilms.identity_delivery import RecoveryDelivery, get_recovery_delivery
from app.ilms.identity_models import AuthSession, AuthThrottle, AuditEvent, Invitation, Profile, Recovery, ScopeGrant
from app.ilms.pitch_boundary import PITCH_ACCOUNTS, lock_pitch_district
from app.ilms.records_contracts import FarmCreate
from app.ilms.records_models import IlmsFarm, IlmsSpecies
from app.ilms.records_service import create_farm
from app.models.user import User
from app.shared.enums import AccountStatus, UserRole

router = APIRouter(prefix="/ilms", tags=["ILMS identity"])
ACCESS_TTL = timedelta(minutes=15)
REFRESH_TTL = timedelta(days=7)
RESET_TTL = timedelta(minutes=10)
ACTIVATION_ROLES = frozenset({"partner", "extension"}) | STAFF_ROLES - {"admin"}
BROWSER_ROLES = {"farmer": "livestock-farmer", "crop": "crop-farmer", "partner": "market-partner", "extension": "extension-worker"}
LIMITED_DELEGATIONS = ILMS_PERMISSIONS - {"manage-permissions"}
DEFAULT_PREFERENCES = dict.fromkeys(("healthAdvisories", "farmReminders", "messages", "exchangeUpdates", "extensionUpdates"), True)
RESET_RESPONSE = {"accepted": True, "message": "If the account is eligible, check the registered phone for a code."}


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", populate_by_name=True)


class Credentials(Body):
    phone: str = Field(max_length=32)
    password: SecretStr


class Register(Credentials):
    full_name: str = Field(alias="fullName", min_length=2, max_length=255)
    role: Literal["farmer", "crop", "livestock-farmer", "crop-farmer"]
    accepted_privacy: bool = Field(alias="acceptedPrivacy")


class Acknowledge(Body):
    accepted: bool


class Refresh(Body):
    refresh_token: SecretStr = Field(alias="refreshToken")


class ResetRequest(Body):
    phone: str = Field(max_length=32)


class ResetComplete(Credentials):
    code: SecretStr


class PasswordChange(Body):
    current_password: SecretStr = Field(alias="currentPassword")
    password: SecretStr


class Onboard(Body):
    farm_name: str | None = Field(default=None, alias="farmName", max_length=160)
    state: Literal["Plateau"] = "Plateau"
    lga: str = Field(max_length=80)
    community: str = Field(min_length=1, max_length=120)
    language: Literal["English"] = "English"
    species: list[str] = Field(default_factory=list, max_length=10)
    activate_livestock: bool = Field(default=False, alias="activateLivestock")
    provision_first_farm: bool = Field(default=False, alias="provisionFirstFarm", strict=True)


class NameChange(Body):
    full_name: str = Field(alias="fullName", min_length=2, max_length=255)


class Preferences(Body):
    health_advisories: bool = Field(alias="healthAdvisories")
    farm_reminders: bool = Field(alias="farmReminders")
    messages: bool
    exchange_updates: bool = Field(alias="exchangeUpdates")
    extension_updates: bool = Field(alias="extensionUpdates")


class InviteIssue(Body):
    phone: str = Field(max_length=32)
    role: Literal["partner", "extension", "health", "supervisor", "value", "coordinator", "security"]
    district: str = Field(max_length=80)
    organization: str = Field(min_length=2, max_length=160)


class AcceptInvite(Credentials):
    full_name: str = Field(alias="fullName", min_length=2, max_length=255)
    accepted_privacy: bool = Field(alias="acceptedPrivacy")
    code: SecretStr


class StatusChange(Body):
    active: bool


class Assignment(Body):
    district: str = Field(max_length=80)
    role: Literal["partner", "extension", "health", "supervisor", "value", "coordinator", "security"]


class Grant(Body):
    permission: str = Field(max_length=80)
    district: str = Field(max_length=80)


class Verification(Body):
    reference: str = Field(min_length=3, max_length=160)
    expected_verified_at: datetime | None = Field(default=None, alias="expectedVerifiedAt")


def phone_number(value: str) -> str:
    normalized = re.sub(r"[\s()\-]", "", value)
    return re.sub(r"^(?:\+234|234)", "0", normalized)


def checked_phone(value: str) -> str:
    phone = phone_number(value)
    if not re.fullmatch(r"0[789][01][0-9]{8}", phone):
        raise HTTPException(422, "Enter a valid Nigerian mobile number.")
    return phone


def checked_password(password: SecretStr) -> str:
    value = password.get_secret_value()
    if not 8 <= len(value) <= 128:
        raise HTTPException(422, "Use a password between 8 and 128 characters.")
    return value


def checked_district(district: str) -> str:
    if district not in DISTRICTS:
        raise HTTPException(422, "Choose a supported Plateau local government area.")
    return district


def checked_name(value: str) -> str:
    if len(value.strip()) < 2:
        raise HTTPException(422, "Enter a valid name.")
    return value.strip()


def throttle(db: Session, request: Request, purpose: str, phone: str, *, attempts: int = 5) -> None:
    now = utcnow()
    host = request.client.host if request.client else "unknown"
    keys = [(digest("rate", purpose + ":host:" + host), 40), (digest("rate", purpose + ":phone:" + phone), attempts)]
    for key, maximum in sorted(keys):
        db.execute(insert(AuthThrottle).values(key=key, window_started=now, attempts=0).on_conflict_do_nothing())
        bucket = db.scalar(select(AuthThrottle).where(AuthThrottle.key == key).with_for_update())
        if now - bucket.window_started >= timedelta(minutes=15):
            bucket.window_started = now
            bucket.attempts = 0
        if bucket.attempts >= maximum:
            db.commit()
            raise HTTPException(429, "Too many requests. Try again later.", headers={"Retry-After": "900"})
        bucket.attempts += 1
    db.commit()


@lru_cache(maxsize=1)
def dummy_hash() -> str:
    return get_password_hash(secrets.token_urlsafe(24))


def authentic(password: str, password_hash: str) -> bool:
    try:
        return len(password) <= 128 and verify_password(password, password_hash)
    except ValueError:
        return False


def account_rows(db: Session, user_id: UUID, *, locked: bool = False) -> tuple[User, Profile]:
    query = select(User, Profile).join(Profile, Profile.user_id == User.id).where(User.id == user_id)
    row = db.execute(query.with_for_update() if locked else query).first()
    if row is None:
        raise HTTPException(404, "Account not found")
    return row[0], row[1]


def view_profile(user: User, profile: Profile, actor: Actor | None = None) -> dict:
    role_permissions = ROLE_PERMISSIONS.get(profile.role, frozenset())
    if actor:
        role_permissions = role_permissions | actor.permissions | frozenset(p for p, d in actor.scoped_grants if d == profile.district)
    return {
        "id": user.id, "fullName": user.full_name, "phone": user.phone,
        "role": BROWSER_ROLES.get(profile.role, "lpres-admin"),
        "domainRole": profile.role if profile.role in STAFF_ROLES else None,
        "active": user.status == AccountStatus.ACTIVE, "onboardingComplete": profile.onboarding_complete,
        "lga": profile.district, "state": "Plateau" if profile.district else None,
        "jurisdiction": [profile.district] if profile.district else [],
        "community": profile.community, "farmName": profile.farm_name,
        "species": profile.species, "language": profile.language, "organization": profile.organization,
        "verifiedAt": profile.verified_at, "phoneVerified": bool(profile.phone_verified_at),
        "notificationPreferences": {**DEFAULT_PREFERENCES, **profile.notification_preferences},
        "permissions": sorted(role_permissions),
    }


def issue(db: Session, user: User, profile: Profile, current: AuthSession | None = None) -> dict:
    now = utcnow()
    access, refresh = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
    if current is None:
        current = AuthSession(id=uuid4(), user_id=user.id, created_at=now, refresh_expires_at=now + REFRESH_TTL)
        db.add(current)
    current.access_digest = digest("access", access)
    current.refresh_digest = digest("refresh", refresh)
    current.access_expires_at = now + ACCESS_TTL
    return {"accessToken": access, "refreshToken": refresh, "tokenType": "bearer",
            "expiresIn": int(ACCESS_TTL.total_seconds()), "session": view_profile(user, profile)}


def private_response(response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"


def revoke(db: Session, user_id: UUID, *, except_id: UUID | None = None) -> None:
    predicate = (AuthSession.user_id == user_id, AuthSession.revoked_at.is_(None))
    if except_id:
        predicate += (AuthSession.id != except_id,)
    db.execute(update(AuthSession).where(*predicate).values(revoked_at=utcnow()))


@router.post("/auth/register", status_code=202)
def register(body: Register, request: Request, db: Session = Depends(get_db)) -> dict:
    phone, password = checked_phone(body.phone), checked_password(body.password)
    name = checked_name(body.full_name)
    if not body.accepted_privacy:
        raise HTTPException(422, "Accept the privacy notice before registering.")
    throttle(db, request, "register", phone, attempts=4)
    role = "farmer" if body.role in {"farmer", "livestock-farmer"} else "crop"
    user_id = uuid4()
    hashed = get_password_hash(password)
    db.add(User(id=user_id, full_name=name, phone=phone, hashed_password=hashed, role=UserRole.FARMER, status=AccountStatus.ACTIVE))
    try:
        db.flush()
        db.add(Profile(user_id=user_id, role=role, privacy_accepted_at=utcnow()))
        audit(db, user_id, "identity.registered", "account", user_id)
        db.commit()
    except IntegrityError:
        db.rollback()
    return {"accepted": True}


@router.post("/auth/login")
def login(body: Credentials, request: Request, response: Response, db: Session = Depends(get_db)) -> dict:
    phone, password = phone_number(body.phone), body.password.get_secret_value()
    throttle(db, request, "login", phone)
    query = select(User, Profile).join(Profile, Profile.user_id == User.id).where(User.phone == phone)
    row = db.execute(query).first()
    valid = authentic(password, row[0].hashed_password if row else dummy_hash())
    if not row or not valid or row[0].status != AccountStatus.ACTIVE:
        raise unauthorized()
    user, profile = account_rows(db, row[0].id, locked=True)
    # A concurrent reset or suspension invalidates the previously checked credential.
    db.refresh(user)
    if user.status != AccountStatus.ACTIVE or not authentic(password, user.hashed_password):
        raise unauthorized()
    private_response(response)
    result = issue(db, user, profile)
    audit(db, user.id, "identity.signed_in", "account", user.id)
    db.commit()
    return result


@router.post("/auth/refresh")
def refresh(body: Refresh, response: Response, db: Session = Depends(get_db)) -> dict:
    token = body.refresh_token.get_secret_value()
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        raise unauthorized()
    key = digest("refresh", token)
    present = db.scalar(select(AuthSession.user_id).where(AuthSession.refresh_digest == key))
    if present is None:
        raise unauthorized()
    user, profile = account_rows(db, present, locked=True)
    current = db.scalar(select(AuthSession).where(AuthSession.refresh_digest == key).with_for_update())
    if not current or user.status != AccountStatus.ACTIVE or current.revoked_at or current.refresh_expires_at <= utcnow():
        raise unauthorized()
    private_response(response)
    result = issue(db, user, profile, current)
    db.commit()
    return result


@router.post("/auth/logout", status_code=204)
def logout(actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    db.execute(update(AuthSession).where(AuthSession.id == actor.session_id, AuthSession.user_id == actor.user_id)
               .values(revoked_at=utcnow()))
    db.commit()


@router.post("/auth/logout-all", status_code=204)
def logout_all(actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    account_rows(db, actor.user_id, locked=True)
    revoke(db, actor.user_id)
    audit(db, actor, "identity.sessions_revoked", "account", actor.user_id)
    db.commit()


@router.get("/auth/recovery/availability")
def recovery_availability(provider: RecoveryDelivery = Depends(get_recovery_delivery)):
    return {"available": provider.configured, "channel": "sms" if provider.configured else None}


@router.post("/auth/recovery/request", status_code=202)
def request_recovery(body: ResetRequest, request: Request, db: Session = Depends(get_db),
                     provider: RecoveryDelivery = Depends(get_recovery_delivery)):
    if not provider.configured:
        raise HTTPException(503, "Password recovery delivery is unavailable. Contact L-PRES for account help.")
    phone = checked_phone(body.phone)
    throttle(db, request, "recovery-request", phone, attempts=3)
    user_id = db.scalar(select(User.id).join(Profile, Profile.user_id == User.id).where(User.phone == phone))
    if not user_id or user_id in PITCH_ACCOUNTS:
        return RESET_RESPONSE
    user, _ = account_rows(db, user_id, locked=True)
    if user.status != AccountStatus.ACTIVE:
        return RESET_RESPONSE
    now = utcnow()
    existing = db.scalar(select(Recovery).where(Recovery.user_id == user_id, Recovery.issued_at > now - timedelta(minutes=1)).limit(1))
    if existing:
        return RESET_RESPONSE
    db.execute(update(Recovery).where(Recovery.user_id == user_id, Recovery.consumed_at.is_(None)).values(consumed_at=now))
    challenge_id = uuid4()
    code = f"{secrets.randbelow(1_000_000):06d}"
    db.add(Recovery(id=challenge_id, user_id=user_id, code_digest=digest(f"recovery:{challenge_id}", code),
                    issued_at=now, expires_at=now + RESET_TTL))
    db.commit()
    if not provider.send(phone, code):
        db.execute(update(Recovery).where(Recovery.id == challenge_id).values(consumed_at=utcnow()))
        db.commit()
    return RESET_RESPONSE


@router.post("/auth/recovery/complete", status_code=204)
def complete_recovery(body: ResetComplete, request: Request, db: Session = Depends(get_db),
                      provider: RecoveryDelivery = Depends(get_recovery_delivery)):
    if not provider.configured:
        raise HTTPException(503, "Password recovery delivery is unavailable.")
    phone, password = checked_phone(body.phone), checked_password(body.password)
    code = body.code.get_secret_value()
    throttle(db, request, "recovery-complete", phone, attempts=8)
    invalid = HTTPException(400, "The verification code is invalid or expired.")
    user_id = db.scalar(select(User.id).where(User.phone == phone))
    if not user_id or user_id in PITCH_ACCOUNTS:
        raise invalid
    user, profile = account_rows(db, user_id, locked=True)
    now = utcnow()
    challenge = db.scalar(select(Recovery).where(Recovery.user_id == user_id, Recovery.consumed_at.is_(None),
                                                 Recovery.expires_at > now).order_by(Recovery.issued_at.desc()).limit(1).with_for_update())
    if user.status != AccountStatus.ACTIVE or not challenge or challenge.attempts >= 5:
        raise invalid
    from hmac import compare_digest
    if not re.fullmatch(r"[0-9]{6}", code) or not compare_digest(challenge.code_digest, digest(f"recovery:{challenge.id}", code)):
        challenge.attempts += 1
        db.commit()
        raise invalid
    user.hashed_password = get_password_hash(password)
    profile.phone_verified_at = now
    challenge.consumed_at = now
    revoke(db, user_id)
    audit(db, user_id, "identity.password_reset", "account", user_id)
    db.commit()


@router.post("/auth/password", status_code=204)
def change_password(body: PasswordChange, request: Request, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    password = checked_password(body.password)
    throttle(db, request, "change-password", str(actor.user_id))
    user, _ = account_rows(db, actor.user_id, locked=True)
    current = db.get(AuthSession, actor.session_id) if actor.session_id else None
    if user.status != AccountStatus.ACTIVE or not current or current.revoked_at or current.access_expires_at <= utcnow():
        raise unauthorized()
    old = body.current_password.get_secret_value()
    if not authentic(old, user.hashed_password):
        raise HTTPException(400, "The current password is incorrect.")
    if password == old:
        raise HTTPException(422, "Choose a different password.")
    user.hashed_password = get_password_hash(password)
    db.execute(update(Recovery).where(Recovery.user_id == user.id, Recovery.consumed_at.is_(None)).values(consumed_at=utcnow()))
    revoke(db, user.id, except_id=actor.session_id)
    audit(db, actor, "identity.password_changed", "account", user.id)
    db.commit()


@router.get("/auth/me")
def me(response: Response, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    private_response(response)
    return view_profile(*account_rows(db, actor.user_id), actor)


@router.patch("/profile")
def profile_update(body: NameChange, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    user, profile = account_rows(db, actor.user_id, locked=True)
    user.full_name = checked_name(body.full_name)
    db.commit()
    return view_profile(user, profile, actor)


@router.put("/profile/preferences")
def preferences_update(body: Preferences, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    user, profile = account_rows(db, actor.user_id, locked=True)
    profile.notification_preferences = body.model_dump(by_alias=True)
    db.commit()
    return view_profile(user, profile, actor)


@router.put("/profile/onboarding")
def onboarding(body: Onboard, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    if actor.role not in PUBLIC_ROLES:
        raise HTTPException(403, "Only farmers can change farming details.")
    user, profile = account_rows(db, actor.user_id, locked=True)
    if profile.role not in PUBLIC_ROLES:
        raise HTTPException(403, "Only farmers can change farming details.")
    district = checked_district(body.lga)
    lock_pitch_district(db, district)
    active_species = db.scalars(select(IlmsSpecies).where(IlmsSpecies.active.is_(True)))
    available = {alias: item.code for item in active_species for alias in (item.code.casefold(), item.label.casefold())}
    if "other" in available:
        available["other approved livestock"] = "other"
    species = list(dict.fromkeys(available.get(entry.strip().casefold()) for entry in body.species))
    community = body.community.strip()
    farm_name = (body.farm_name or "").strip()
    livestock = profile.role == "farmer" or body.activate_livestock
    if not community or None in species:
        raise HTTPException(422, "Enter a community and choose supported livestock species.")
    if livestock and (not farm_name or not species):
        raise HTTPException(422, "Livestock farmers must specify a farm name and at least one species.")
    if livestock and body.provision_first_farm:
        # The account lock serializes setup retries. A profile is not a farm ID:
        # even renamed or inactive holdings must not be replaced or overwritten.
        existing = db.scalar(select(IlmsFarm.id).where(
            IlmsFarm.owner_id == user.id, IlmsFarm.farm_type == "livestock",
        ).limit(1))
        if existing is None:
            try:
                holding = FarmCreate(name=farm_name, district=district, community=community, species=species)
            except ValidationError as exc:
                raise HTTPException(422, "Check farm details. Use at most 120 characters for the farm name and 100 for the community.") from exc
            # Use the validated role and district being activated, never client-supplied ownership.
            create_farm(db, Actor(user.id, "farmer", district), holding)
    if profile.district != district or profile.farm_name != (farm_name if livestock else None):
        profile.verified_at = profile.verification_reference = None
    profile.role = "farmer" if livestock else "crop"
    profile.district, profile.community, profile.language = district, community, body.language
    profile.farm_name, profile.species = (farm_name, species) if livestock else (None, [])
    profile.onboarding_complete = True
    audit(db, actor, "identity.onboarding_updated", "account", actor.user_id)
    db.commit()
    return view_profile(user, profile, actor)


@router.post("/staff/invitations", status_code=201)
def issue_invitation(body: InviteIssue, response: Response, actor: Actor = Depends(get_actor),
                     db: Session = Depends(get_db)):
    district, phone = checked_district(body.district), checked_phone(body.phone)
    require_permission(actor, "manage-accounts", district)
    if body.role in STAFF_ROLES and not actor.can("manage-permissions", district):
        raise HTTPException(403, "An authorized staff administrator must invite institutional officers.")
    organization = checked_name(body.organization)
    token, invitation_id = secrets.token_urlsafe(32), uuid4()
    expiry = utcnow() + timedelta(days=7)
    db.add(Invitation(id=invitation_id, issuer_id=actor.user_id, phone=phone, role=body.role, district=district,
                      organization=organization, token_digest=digest("invitation", token), expires_at=expiry))
    audit(db, actor, "identity.invitation_issued", "invitation", invitation_id, context={"role": body.role, "district": district})
    db.commit()
    private_response(response)
    return {"id": invitation_id, "code": token, "expiresAt": expiry}


@router.post("/staff/invitations/{invitation_id}/revoke", status_code=204)
def revoke_invitation(invitation_id: UUID, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    invitation = db.scalar(select(Invitation).where(Invitation.id == invitation_id).with_for_update())
    if not invitation or not actor.can("manage-accounts", invitation.district):
        raise HTTPException(404, "Invitation not found")
    if invitation.role in STAFF_ROLES:
        require_permission(actor, "manage-permissions", invitation.district)
    if invitation.accepted_at is None and invitation.revoked_at is None:
        invitation.revoked_at = utcnow()
        audit(db, actor, "identity.invitation_revoked", "invitation", invitation_id)
    db.commit()


@router.post("/auth/invitations/accept")
def accept_invitation(body: AcceptInvite, request: Request, response: Response, db: Session = Depends(get_db)):
    phone, password = checked_phone(body.phone), checked_password(body.password)
    token = body.code.get_secret_value()
    if not body.accepted_privacy:
        raise HTTPException(422, "Accept the privacy notice before accepting an invitation.")
    throttle(db, request, "accept-invitation", phone)
    invalid = HTTPException(400, "Invalid or expired invitation.")
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        raise invalid
    invitation = db.scalar(select(Invitation).where(Invitation.phone == phone, Invitation.token_digest == digest("invitation", token))
                           .with_for_update())
    now = utcnow()
    if (not invitation or invitation.expires_at <= now or invitation.accepted_at or invitation.revoked_at
        or invitation.role not in ACTIVATION_ROLES):
        raise invalid
    lock_pitch_district(db, invitation.district)
    # Authorization to accept expires with the original issuer's eligibility.
    issuer, workspace = account_rows(db, invitation.issuer_id)
    issuer_grants = db.execute(select(ScopeGrant.permission, ScopeGrant.district)
                              .where(ScopeGrant.user_id == issuer.id, ScopeGrant.revoked_at.is_(None))).all()
    issuer_actor = Actor(issuer.id, workspace.role, workspace.district,
                         frozenset({"global-scope"}) if ("global-scope", "*") in issuer_grants and workspace.role == "admin" else frozenset(),
                         scoped_grants=frozenset((p, d) for p, d in issuer_grants))
    if issuer.status != AccountStatus.ACTIVE or not issuer_actor.can("manage-accounts", invitation.district):
        raise invalid
    if invitation.role in STAFF_ROLES and not issuer_actor.can("manage-permissions", invitation.district):
        raise invalid
    if db.scalar(select(User.id).where(User.phone == phone)):
        raise invalid
    user = User(id=uuid4(), full_name=checked_name(body.full_name), phone=phone, hashed_password=get_password_hash(password),
                role=UserRole.INSTITUTIONAL_USER, status=AccountStatus.ACTIVE)
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise invalid from None
    profile = Profile(user_id=user.id, role=invitation.role, district=invitation.district,
                      organization=invitation.organization, onboarding_complete=True, privacy_accepted_at=now,
                      species=[], notification_preferences={}, language="English")
    db.add(profile)
    invitation.accepted_at = now
    private_response(response)
    result = issue(db, user, profile)
    audit(db, user.id, "identity.invitation_accepted", "invitation", invitation.id)
    db.commit()
    return result


def visible_districts(actor: Actor, permission: str) -> set[str]:
    return {district for district in DISTRICTS if actor.can(permission, district)}


def scoped_accounts(db: Session, actor: Actor, permission: str, limit: int = 50,
                    offset: int = 0) -> list[tuple[User, Profile]]:
    districts = visible_districts(actor, permission)
    if not districts:
        raise HTTPException(403, "No assigned access to account records.")
    query = (select(User, Profile).join(Profile, Profile.user_id == User.id)
             .where(Profile.district.in_(districts)).order_by(User.full_name, User.id).offset(offset).limit(limit))
    return list(db.execute(query).all())


@router.get("/staff/accounts")
def list_accounts(limit: int = 50, offset: int = 0, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    if not 1 <= limit <= 100 or offset < 0:
        raise HTTPException(422, "Invalid pagination.")
    return {"items": [view_profile(user, profile) for user, profile in scoped_accounts(db, actor, "manage-accounts", limit, offset)],
            "limit": limit, "offset": offset}


def controlled_target(db: Session, actor: Actor, account_id: UUID, permission: str) -> tuple[User, Profile]:
    if account_id == actor.user_id:
        raise HTTPException(403, "You cannot manage your own account through this operation.")
    user, profile = account_rows(db, account_id, locked=True)
    if not profile.district or not actor.can(permission, profile.district):
        raise HTTPException(404, "Account not found")
    return user, profile


@router.patch("/staff/accounts/{account_id}/status")
def account_status(account_id: UUID, body: StatusChange, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    user, profile = controlled_target(db, actor, account_id, "manage-accounts")
    if profile.role == "admin":
        raise HTTPException(403, "Platform administrators require separate operator controls.")
    if profile.role in STAFF_ROLES:
        require_permission(actor, "manage-permissions", profile.district)
    next_status = AccountStatus.ACTIVE if body.active else AccountStatus.SUSPENDED
    if user.status != next_status:
        user.status = next_status
        if not body.active:
            revoke(db, user.id)
            db.execute(update(Recovery).where(Recovery.user_id == user.id, Recovery.consumed_at.is_(None)).values(consumed_at=utcnow()))
        audit(db, actor, "identity.account_activated" if body.active else "identity.account_suspended", "account", account_id)
    db.commit()
    return view_profile(user, profile)


@router.patch("/staff/accounts/{account_id}/assignment")
def update_assignment(account_id: UUID, body: Assignment, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    user, profile = controlled_target(db, actor, account_id, "manage-permissions")
    target_district = checked_district(body.district)
    require_permission(actor, "manage-permissions", target_district)
    lock_pitch_district(db, target_district)
    if profile.role in PUBLIC_ROLES or profile.role == "admin":
        raise HTTPException(403, "Only institutional assignments can be updated through this operation.")
    previous = {"role": profile.role, "district": profile.district}
    if profile.role == body.role and profile.district == target_district:
        return view_profile(user, profile)
    if profile.role in {"partner", "extension"} and profile.role != body.role:
        raise HTTPException(409, "A separate authorized onboarding is required for a different institutional workspace.")
    if profile.role in STAFF_ROLES and body.role not in STAFF_ROLES:
        raise HTTPException(409, "Staff assignments must remain within the staff workspace.")
    profile.role, profile.district = body.role, target_district
    revoke(db, user.id)
    # Old delegation is not silently carried into a new role or district.
    db.execute(update(ScopeGrant).where(ScopeGrant.user_id == user.id, ScopeGrant.revoked_at.is_(None))
               .values(revoked_at=utcnow()))
    audit(db, actor, "identity.assignment_updated", "account", account_id,
          context={"previous": previous, "role": body.role, "district": target_district})
    db.commit()
    return view_profile(user, profile)


@router.get("/staff/accounts/{account_id}/grants")
def list_grants(account_id: UUID, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    controlled_target(db, actor, account_id, "manage-permissions")
    grants = db.scalars(select(ScopeGrant).where(ScopeGrant.user_id == account_id, ScopeGrant.revoked_at.is_(None))).all()
    return {"items": [{"id": grant.id, "permission": grant.permission, "district": grant.district}
                      for grant in grants if actor.can("manage-permissions", grant.district)]}


@router.post("/staff/accounts/{account_id}/grants", status_code=201)
def delegate_grant(account_id: UUID, body: Grant, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    user, profile = controlled_target(db, actor, account_id, "manage-permissions")
    district = checked_district(body.district)
    require_permission(actor, "manage-permissions", district)
    if (profile.role not in STAFF_ROLES or profile.role == "admin" or user.status != AccountStatus.ACTIVE
        or body.permission not in LIMITED_DELEGATIONS or not actor.can(body.permission, district)):
        raise HTTPException(403, "This permission may not be delegated to this account.")
    duplicate = db.scalar(select(ScopeGrant.id).where(ScopeGrant.user_id == account_id, ScopeGrant.permission == body.permission,
                                                     ScopeGrant.district == district, ScopeGrant.revoked_at.is_(None)))
    if duplicate:
        raise HTTPException(409, "A grant already exists in this scope.")
    grant_id = uuid4()
    db.add(ScopeGrant(id=grant_id, user_id=account_id, granted_by=actor.user_id, permission=body.permission,
                      district=district, created_at=utcnow()))
    audit(db, actor, "identity.permission_delegated", "permission", grant_id,
          context={"accountId": str(account_id), "permission": body.permission, "district": district})
    db.commit()
    return {"id": grant_id, "permission": body.permission, "district": district}


@router.delete("/staff/accounts/{account_id}/grants/{grant_id}", status_code=204)
def revoke_grant(account_id: UUID, grant_id: UUID, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    controlled_target(db, actor, account_id, "manage-permissions")
    grant = db.scalar(select(ScopeGrant).where(ScopeGrant.id == grant_id, ScopeGrant.user_id == account_id).with_for_update())
    if not grant or not actor.can("manage-permissions", grant.district):
        raise HTTPException(404, "Grant not found")
    if not grant.revoked_at:
        grant.revoked_at = utcnow()
        audit(db, actor, "identity.permission_revoked", "permission", grant_id)
    db.commit()


@router.post("/staff/accounts/{account_id}/verification")
def verify_farmer(account_id: UUID, body: Verification, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    user, profile = controlled_target(db, actor, account_id, "verify-farmers")
    if profile.role not in PUBLIC_ROLES or not profile.onboarding_complete or user.status != AccountStatus.ACTIVE:
        raise HTTPException(409, "Select an active, onboarded farmer.")
    reference = body.reference.strip()
    if len(reference) < 3:
        raise HTTPException(422, "Enter an institutional verification reference.")
    # controlled_target holds the account lock. Queue entries assert a pending
    # decision. Only an account manager can deliberately revise existing evidence.
    manager = actor.can("manage-accounts", profile.district)
    if ((not manager and profile.verified_at is not None) or
            ("expected_verified_at" in body.model_fields_set and profile.verified_at != body.expected_verified_at)):
        raise HTTPException(409, "Farmer verification changed. Refresh before saving.")
    profile.verified_at = utcnow()
    profile.verification_reference = reference
    audit(db, actor, "identity.farmer_verified", "account", account_id)
    if not manager:
        # Verification authority is not a grant to read phone or profile details.
        result = {"id": account_id, "verifiedAt": profile.verified_at}
        db.commit()
        return result
    db.commit()
    return view_profile(user, profile)


@router.get("/staff/audit")
def staff_audit(limit: int = 50, offset: int = 0, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    if not 1 <= limit <= 100 or offset < 0:
        raise HTTPException(422, "Invalid pagination.")
    districts = visible_districts(actor, "read-audit")
    if not districts:
        raise HTTPException(403, "No assigned audit scope.")
    query = select(AuditEvent).order_by(AuditEvent.created_at.desc(), AuditEvent.id).limit(limit).offset(offset)
    if not (actor.role == "admin" and "global-scope" in actor.permissions):
        # The event's recorded resource district, not the actor's current
        # district, determines historical visibility. Untagged events are kept
        # for explicitly global audit officers.
        query = query.where(AuditEvent.context["district"].astext.in_(districts))
    return {"items": [{"id": item.id, "actorId": item.actor_id, "action": item.action,
                       "resourceType": item.resource_type, "resourceId": item.resource_id,
                       "outcome": item.outcome, "createdAt": item.created_at}
                      for item in db.scalars(query).all()], "limit": limit, "offset": offset}
