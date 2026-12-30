"""Deduplicate retries without storing another copy of sensitive form data."""
from uuid import UUID, uuid5

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ilms.identity_models import Profile


def submission(db: Session, actor, model, payload) -> tuple[dict, object | None]:
    """Return validated insert fields and the caller's matching original, if any.

    The entity ID is stable for a particular actor, resource type and request key.
    Serialize creates from the same account in the caller's transaction so parallel
    retries see a committed original before writing events, conversations or notices.
    Only the immutable fields supplied at creation are compared, not workflow state.
    """
    values = payload.model_dump(exclude={"idempotency_key"})
    key: UUID | None = payload.idempotency_key
    if key is None:
        return values, None
    db.execute(select(Profile.user_id).where(Profile.user_id == actor.user_id).with_for_update()).scalar_one()
    identifier = uuid5(actor.user_id, f"{model.__tablename__}:{key}")
    prior = db.get(model, identifier)
    if prior is not None and (prior.farmer_id != actor.user_id or any(
            getattr(prior, name) != value for name, value in values.items())):
        raise HTTPException(409, "This submission key was already used with different details")
    return {**values, "id": identifier}, prior
