"""Intentionally provision an existing active legacy admin, never a new password."""
import argparse
from uuid import UUID

from sqlalchemy import select

from app.database.session import SessionLocal
from app.ilms.access import DISTRICTS, audit, utcnow
from app.ilms.identity_models import Profile, ScopeGrant
from app.models.user import User
from app.shared.enums import AccountStatus, UserRole


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--user-id", type=UUID, required=True)
    parser.add_argument("--district", choices=sorted(DISTRICTS), required=True)
    parser.add_argument("--global-scope", action="store_true", help="Explicit opt-in to all-Plateau permission scope.")
    parser.add_argument("--confirm", action="store_true", required=True)
    args = parser.parse_args()
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.id == args.user_id).with_for_update())
        if not user or user.role != UserRole.ADMIN or user.status != AccountStatus.ACTIVE:
            parser.error("The requested user must already be an active legacy administrator.")
        if db.get(Profile, user.id):
            parser.error("An ILMS profile already exists for this administrator.")
        now = utcnow()
        db.add(Profile(user_id=user.id, role="admin", district=args.district, onboarding_complete=True, privacy_accepted_at=now))
        if args.global_scope:
            db.add(ScopeGrant(user_id=user.id, granted_by=user.id, permission="global-scope", district="*", created_at=now))
        audit(db, user.id, "identity.operator_bootstrap", "account", user.id, context={"district": args.district, "globalScope": args.global_scope})
        db.commit()
    print("ILMS administrator provisioned")


if __name__ == "__main__":
    main()
