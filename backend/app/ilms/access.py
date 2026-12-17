"""Server-owned ILMS authentication, RBAC helpers, and append-only audit."""
import hashlib
import hmac
import re
from dataclasses import dataclass
from datetime import datetime, timezone
from uuid import UUID

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.database.session import get_db
from app.ilms.identity_models import AuditEvent, AuthSession, Profile, ScopeGrant
from app.ilms.pitch_boundary import PITCH_ACCOUNTS, reservation_conflict
from app.models.user import User
from app.shared.enums import AccountStatus

bearer = HTTPBearer(auto_error=False)
PUBLIC_ROLES = frozenset({"farmer", "crop"})
STAFF_ROLES = frozenset({"health", "supervisor", "value", "coordinator", "security", "admin"})
ROLES = PUBLIC_ROLES | STAFF_ROLES | {"partner", "extension"}
DISTRICTS = frozenset(("Barkin Ladi", "Bassa", "Bokkos", "Jos East", "Jos North", "Jos South", "Kanam", "Kanke", "Langtang North", "Langtang South", "Mangu", "Mikang", "Pankshin", "Qua'an Pan", "Riyom", "Shendam", "Wase"))
ROLE_PERMISSIONS = {
    "admin": frozenset({"manage-accounts", "manage-permissions", "read-audit"}),
    "supervisor": frozenset({"verify-farmers", "publish-advisories", "institutional-reports"}),
    "coordinator": frozenset({"manage-extension"}),
    "health": frozenset({"review-health"}),
    "security": frozenset({"review-incidents"}),
    "value": frozenset({"moderate-market"}),
}
ILMS_PERMISSIONS = frozenset().union(*ROLE_PERMISSIONS.values())


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def digest(purpose: str, value: str) -> str:
    return hmac.new(settings.SECRET_KEY.get_secret_value().encode(), (purpose + ":" + value).encode(), hashlib.sha256).hexdigest()


@dataclass(frozen=True, slots=True)
class Actor:
    user_id: UUID
    role: str
    district: str | None
    permissions: frozenset[str] = frozenset()
    districts: frozenset[str] = frozenset()
    session_id: UUID | None = None
    scoped_grants: frozenset[tuple[str, str]] = frozenset()

    @property
    def is_staff(self) -> bool:
        return self.role in STAFF_ROLES

    def covers(self, district: str | None) -> bool:
        return bool(district and (district == self.district or district in self.districts or
                                  self.role == "admin" and "global-scope" in self.permissions))

    def can(self, permission: str, district: str | None = None) -> bool:
        inherent = permission in ROLE_PERMISSIONS.get(self.role, frozenset()) or permission in self.permissions
        if district is None:
            return inherent or any(p == permission for p, _ in self.scoped_grants)
        role_scope = district == self.district or district in self.districts or (
            self.role == "admin" and "global-scope" in self.permissions
        )
        return (inherent and role_scope) or (permission, district) in self.scoped_grants

    def owns(self, user_id: UUID) -> bool:
        return self.user_id == user_id


def unauthorized() -> HTTPException:
    return HTTPException(401, "Could not validate credentials", headers={"WWW-Authenticate": "Bearer"})


def get_actor(request: Request, credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
              db: Session = Depends(get_db)) -> Actor:
    token = credentials.credentials if credentials else ""
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        raise unauthorized()
    secret = digest("access", token)
    row = db.execute(
        select(AuthSession, User, Profile)
        .join(User, User.id == AuthSession.user_id)
        .join(Profile, Profile.user_id == User.id)
        .where(AuthSession.access_digest == secret, AuthSession.revoked_at.is_(None),
               AuthSession.access_expires_at > utcnow())
    ).first()
    if row is None:
        raise unauthorized()
    session, user, profile = row
    if user.status != AccountStatus.ACTIVE or profile.role not in ROLES:
        raise HTTPException(403, "Account inactive or unauthorized")
    if user.id in PITCH_ACCOUNTS and reservation_conflict(db, user.id, profile.district):
        raise HTTPException(403, "This workspace is temporarily unavailable.")
    path = request.url.path.removeprefix(settings.API_V1_STR).removeprefix("/ilms")
    if profile.role in PUBLIC_ROLES and not profile.onboarding_complete and not (path.startswith("/auth/") or path == "/profile" or path.startswith("/profile/")):
        raise HTTPException(403, "Complete onboarding before accessing your workspace.")
    grants = db.execute(select(ScopeGrant.permission, ScopeGrant.district)
                        .where(ScopeGrant.user_id == user.id, ScopeGrant.revoked_at.is_(None))).all()
    # One separately provisioned capability can grant platform-wide bootstrap
    # scope; regular grant endpoints can never assign this permission.
    permissions = frozenset({"global-scope"}) if ("global-scope", "*") in grants and profile.role == "admin" else frozenset()
    actor = Actor(user.id, profile.role, profile.district, permissions,
                  frozenset(), session.id, frozenset((p, d) for p, d in grants))
    request.state.ilms_actor = actor
    return actor


def require(actor: Actor, *roles: str) -> Actor:
    if actor.role not in roles:
        raise HTTPException(403, "Operation not permitted")
    return actor


def require_permission(actor: Actor, permission: str, district: str | None = None) -> Actor:
    if not actor.can(permission, district):
        raise HTTPException(403, "Operation not permitted within this scope")
    return actor


def audit(db: Session, actor: Actor | UUID | None, action: str, resource_type: str,
          resource_id: UUID | str | None = None, *, outcome: str = "success",
          context: dict | None = None) -> None:
    db.add(AuditEvent(actor_id=actor.user_id if isinstance(actor, Actor) else actor, action=action,
                      resource_type=resource_type, resource_id=None if resource_id is None else str(resource_id),
                      outcome=outcome, context=context or {}, created_at=utcnow()))
