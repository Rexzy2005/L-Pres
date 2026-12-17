"""Farm and animal authorization used by all ILMS domains."""

from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ilms.access import Actor
from app.ilms.records_models import IlmsAnimal, IlmsFarm, IlmsFarmAssignment


def farm_scope(db: Session, actor: Actor):
    if actor.role in ("farmer", "crop"):
        return IlmsFarm.owner_id == actor.user_id
    if actor.role == "extension":
        return IlmsFarm.id.in_(select(IlmsFarmAssignment.farm_id).where(
            IlmsFarmAssignment.user_id == actor.user_id, IlmsFarmAssignment.active.is_(True)
        ))
    if actor.role in ("supervisor", "health", "coordinator", "value", "security"):
        districts = set(actor.districts) | ({actor.district} if actor.district else set())
        grants = {"supervisor":{"institutional-reports","verify-farmers"}, "health":{"review-health"},
                  "coordinator":{"manage-extension"}, "value":{"moderate-market"}, "security":{"review-incidents"}}
        districts |= {d for p,d in actor.scoped_grants if p in grants[actor.role] and d != "*"}
        return IlmsFarm.district.in_(districts)
    if actor.role == "admin" and actor.can("farm:read"):
        districts = set(actor.districts) | ({actor.district} if actor.district else set())
        return IlmsFarm.district.in_(districts)
    return IlmsFarm.id.is_(None)


def farm_for_actor(db: Session, actor: Actor, farm_id: UUID, *, write: bool = False, lock: bool = False) -> IlmsFarm:
    query = select(IlmsFarm).where(IlmsFarm.id == farm_id, farm_scope(db, actor))
    if lock:
        query = query.execution_options(populate_existing=True).with_for_update()
    farm = db.scalar(query)
    if farm is None:
        raise HTTPException(404, "Farm not found.")
    if write and (not farm.active or farm.owner_id != actor.user_id or actor.role != "farmer" or farm.farm_type != "livestock"):
        raise HTTPException(403, "This farm record is read-only for your account.")
    return farm


def animal_for_actor(db: Session, actor: Actor, animal_id: UUID, *, write: bool = False, lock: bool = False) -> IlmsAnimal:
    # Acquire the farm row before the animal when a domain needs mutation locks.
    farm_id = db.scalar(select(IlmsAnimal.farm_id).where(IlmsAnimal.id == animal_id))
    if farm_id is None:
        raise HTTPException(404, "Animal not found.")
    farm_for_actor(db, actor, farm_id, write=write, lock=lock)
    query = select(IlmsAnimal).where(IlmsAnimal.id == animal_id, IlmsAnimal.farm_id == farm_id)
    animal = db.scalar(query.execution_options(populate_existing=True).with_for_update() if lock else query)
    if animal is None:
        raise HTTPException(404, "Animal not found.")
    return animal
