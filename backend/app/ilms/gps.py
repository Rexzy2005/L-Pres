"""Scoped livestock tracking API and normalized authenticated ingestion adapter."""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from hmac import compare_digest
from secrets import token_urlsafe
from typing import Annotated
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.ilms.access import DISTRICTS, Actor, audit, get_actor
from app.ilms.gps_blocks import UNRESOLVED, close_animal_pairing
from app.ilms.gps_models import (
    FenceTransition, Geofence, LocalFenceEvent, SecurityIncident, TrackerAssociation, TrackerAudit, TrackerDevice, TrackerEvent,
    TrackerSignal, TrackerZone, TrackingGrant,
)
from app.ilms.hardware_registry_models import HardwareRegistry
from app.ilms.gps_schemas import (
    CAPABILITY, AssociationInput, DeviceInput, DeviceStateInput, GrantInput, IncidentInput,
    IncidentUpdateInput, LibraryZoneInput, TelemetryInput, ZoneAssignmentInput, ZoneInput, parse_telemetry,
)
from app.ilms.gps_geofence import assign_zone, current_zone, evaluate_fix, fence_view, state_view
from app.ilms.records_models import IlmsAnimal, IlmsAnimalIdentifier, IlmsFarm, IlmsFarmRecord
from app.ilms.identity_models import Profile, ScopeGrant
from app.models.user import User
from app.shared.enums import AccountStatus

router = APIRouter(prefix="/tracking", tags=["ILMS tracking and security"])
auth_device = HTTPBearer(auto_error=False, scheme_name="TrackerBearer")
RATE_LIMIT = 120  # HTTP safety budget, not a claimed device cadence.
EVENT_AGE = timedelta(days=7)  # Ingest replay window, not a hardware characteristic.
FUTURE_SKEW = timedelta(minutes=5)
LIMIT = Annotated[int, Query(ge=1, le=100)]


def now() -> datetime:
    return datetime.now(timezone.utc)


def digest(value: str) -> str:
    return sha256(value.encode("utf-8")).hexdigest()


def commit(db: Session) -> None:
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Tracking data changed concurrently or conflicts with an existing record") from None


def farm_for(db: Session, farm_id: UUID, *, lock: bool = False) -> IlmsFarm:
    query = select(IlmsFarm).where(IlmsFarm.id == farm_id)
    farm = db.scalar(query.with_for_update().execution_options(populate_existing=True) if lock else query)
    if not farm:
        raise HTTPException(404, "Tracking resource unavailable")
    return farm


def animal_for(db: Session, animal_id: UUID, *, lock: bool = False) -> IlmsAnimal:
    query = select(IlmsAnimal).where(IlmsAnimal.id == animal_id)
    animal = db.scalar(query.with_for_update().execution_options(populate_existing=True) if lock else query)
    if not animal:
        raise HTTPException(404, "Tracking resource unavailable")
    return animal


def device_for(db: Session, device_id: UUID, *, lock: bool = False) -> TrackerDevice:
    query = select(TrackerDevice).where(TrackerDevice.id == device_id)
    device = db.scalar(query.with_for_update().execution_options(populate_existing=True) if lock else query)
    if not device:
        raise HTTPException(404, "Tracking resource unavailable")
    return device


def authorize(db: Session, actor: Actor, farm: IlmsFarm, *, precise: bool = False,
              owner_only: bool = False, administration: bool = False) -> None:
    if administration and actor.role == "admin" and actor.can("manage-accounts", farm.district):
        return
    if not administration and actor.role == "farmer" and farm.owner_id == actor.user_id:
        return
    if not administration and not owner_only and actor.role == "security" and actor.can("review-incidents", farm.district):
        grant = db.get(TrackingGrant, (farm.id, actor.user_id))
        if grant and grant.revoked_at is None and (not precise or grant.precise):
            return
    # Return the same error for nonexistent and out-of-scope resources.
    raise HTTPException(404, "Tracking resource unavailable")


def local_audit(db: Session, actor: Actor, kind: str, resource: UUID, action: str,
                at: datetime, note: str | None = None) -> None:
    db.add(TrackerAudit(actor_id=actor.user_id, resource_type=kind, resource_id=resource,
                        action=action, at=at, note=note))
    # Central audit is deliberately coordinate-, note-, and credential-free.
    audit(db, actor, "tracking." + action, kind, resource)


def association_view(a: TrackerAssociation | None):
    if not a:
        return None
    return {"id": a.id, "animal_id": a.animal_id, "site_name": a.site_name,
            "started_at": a.started_at, "ended_at": a.ended_at}


def current_association(db: Session, device_id: UUID, *, lock: bool = False):
    q = select(TrackerAssociation).where(
        TrackerAssociation.device_id == device_id, TrackerAssociation.ended_at.is_(None)
    )
    return db.scalar(q.with_for_update() if lock else q)


def device_view(d: TrackerDevice, a: TrackerAssociation | None = None):
    return {"id": d.id, "farm_id": d.farm_id, "serial": d.serial, "status": d.status,
            "capabilities": d.capabilities, "stale_after_seconds": d.stale_after_seconds,
            "association": association_view(a)}


def cache_private(response: Response):
    response.headers["Cache-Control"] = "no-store"


@router.post("/devices", status_code=201)
def provision(body: DeviceInput, response: Response, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    farm = farm_for(db, body.farm_id)
    authorize(db, actor, farm, administration=True)
    if len(set(body.capabilities)) != len(body.capabilities):
        raise HTTPException(422, "Capabilities must not be repeated")
    token, at = token_urlsafe(32), now()
    device = TrackerDevice(id=uuid4(), farm_id=farm.id,
                           serial=body.serial, capabilities=body.capabilities,
                           stale_after_seconds=body.stale_after_seconds, status="pending",
                           credential_digest=digest(token), credential_epoch=at, created_at=at)
    db.add(device)
    local_audit(db, actor, "tracker_device", device.id, "provisioned", at)
    commit(db)
    cache_private(response)
    return {**device_view(device), "ingest_token": token}


@router.put("/devices/{device_id}/status")
def set_device_status(device_id: UUID, body: DeviceStateInput, actor: Actor = Depends(get_actor),
                      db: Session = Depends(get_db)):
    d = device_for(db, device_id, lock=True)
    authorize(db, actor, farm_for(db, d.farm_id), administration=True)
    if d.status == "revoked":
        raise HTTPException(409, "A revoked tracker cannot be reactivated")
    if body.status == "active":
        native = db.get(HardwareRegistry, d.id)
        if native is not None and native.claimed_at is None:
            raise HTTPException(409, "The intended farm owner must claim this native tracker before activation")
    at = now()
    d.status = body.status
    if body.status == "revoked":
        d.credential_digest = None
        if pairing := current_association(db, device_id, lock=True):
            pairing.ended_at = at
    local_audit(db, actor, "tracker_device", d.id, "status_" + body.status, at)
    commit(db)
    return device_view(d, current_association(db, d.id))


@router.post("/devices/{device_id}/credential")
def rotate_credential(device_id: UUID, response: Response, actor: Actor = Depends(get_actor),
                      db: Session = Depends(get_db)):
    d = device_for(db, device_id, lock=True)
    authorize(db, actor, farm_for(db, d.farm_id), administration=True)
    if d.status == "revoked":
        raise HTTPException(409, "A revoked tracker cannot issue a credential")
    token, at = token_urlsafe(32), now()
    d.credential_digest, d.credential_epoch = digest(token), at
    local_audit(db, actor, "tracker_device", d.id, "credential_rotated", at)
    commit(db)
    cache_private(response)
    return {"id": d.id, "ingest_token": token}


@router.get("/farms")
def tracking_farms(response: Response, limit: LIMIT = 50, after: UUID | None = None,
                   actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    """Discover only farms the tracking actor can use; never include coordinates."""
    cache_private(response)
    q = select(IlmsFarm).where(IlmsFarm.active.is_(True), IlmsFarm.farm_type == "livestock")
    grant_query = None
    if actor.role == "farmer":
        q = q.where(IlmsFarm.owner_id == actor.user_id)
    elif actor.role == "security":
        districts = [district for district in DISTRICTS if actor.can("review-incidents", district)]
        grant_query = select(TrackingGrant.farm_id).where(
            TrackingGrant.officer_id == actor.user_id, TrackingGrant.revoked_at.is_(None))
        q = q.where(IlmsFarm.district.in_(districts), IlmsFarm.id.in_(grant_query))
    elif actor.role == "admin":
        districts = [district for district in DISTRICTS if actor.can("manage-accounts", district)]
        q = q.where(IlmsFarm.district.in_(districts))
    else:
        raise HTTPException(403, "Tracking farm discovery is not available to this role")
    if after is not None:
        q = q.where(IlmsFarm.id > after)
    rows = list(db.scalars(q.order_by(IlmsFarm.id).limit(limit + 1)))
    grants = {}
    if grant_query is not None and rows:
        grants = {g.farm_id: g.precise for g in db.scalars(select(TrackingGrant).where(
            TrackingGrant.farm_id.in_([farm.id for farm in rows[:limit]]),
            TrackingGrant.officer_id == actor.user_id, TrackingGrant.revoked_at.is_(None)))}
    # A grant might be revoked between the initial farm query and the metadata query.
    return {"items": [{"id": f.id, "name": f.name, "district": f.district,
                        "may_view_locations": actor.role == "farmer" or grants.get(f.id, False),
                        "may_manage_devices": actor.role == "admin",
                        "may_manage_grants": actor.role == "admin" and actor.can("manage-permissions", f.district)}
                       for f in rows[:limit] if grant_query is None or f.id in grants],
            "next_after": rows[limit - 1].id if len(rows) > limit else None}


@router.get("/farms/{farm_id}/security-grants")
def security_grants(farm_id: UUID, response: Response, limit: LIMIT = 50, after: UUID | None = None,
                    actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    farm = farm_for(db, farm_id)
    authorize(db, actor, farm, administration=True)
    if not actor.can("manage-permissions", farm.district):
        raise HTTPException(403, "Permission management required")
    cache_private(response)
    scoped_officers = select(ScopeGrant.user_id).where(
        ScopeGrant.permission == "review-incidents", ScopeGrant.district == farm.district,
        ScopeGrant.revoked_at.is_(None))
    query = select(User.id, User.full_name, TrackingGrant.precise, TrackingGrant.revoked_at).join(
        Profile, Profile.user_id == User.id).outerjoin(
        TrackingGrant, (TrackingGrant.officer_id == User.id) & (TrackingGrant.farm_id == farm_id)).where(
        User.status == AccountStatus.ACTIVE, Profile.role == "security",
        (Profile.district == farm.district) | User.id.in_(scoped_officers))
    if after is not None:
        query = query.where(User.id > after)
    rows = db.execute(query.order_by(User.id).limit(limit + 1)).all()
    return {"items": [{"officer_id": row.id, "name": row.full_name,
                        "assigned": row.precise is not None and row.revoked_at is None,
                        "precise": bool(row.precise) and row.revoked_at is None} for row in rows[:limit]],
            "next_after": rows[limit - 1].id if len(rows) > limit else None}


@router.get("/farms/{farm_id}/devices")
def devices(farm_id: UUID, metadata_only: bool = False, limit: LIMIT = 50, after: UUID | None = None,
            actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    farm = farm_for(db, farm_id)
    if metadata_only and actor.role == "admin":
        authorize(db, actor, farm, administration=True)
    else:
        authorize(db, actor, farm, precise=True)
    q = select(TrackerDevice).where(TrackerDevice.farm_id == farm_id)
    if after:
        q = q.where(TrackerDevice.id > after)
    values = list(db.scalars(q.order_by(TrackerDevice.id).limit(limit + 1)))
    return {"items": [device_view(d, None if metadata_only else current_association(db, d.id)) for d in values[:limit]],
            "next_after": values[limit - 1].id if len(values) > limit else None}


@router.put("/devices/{device_id}/association")
def associate(device_id: UUID, body: AssociationInput, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    initial = device_for(db, device_id)
    farm = farm_for(db, initial.farm_id, lock=True)
    authorize(db, actor, farm, owner_only=True)
    animal = animal_for(db, body.animal_id, lock=True) if body.animal_id else None
    if animal is not None and animal.farm_id != farm.id:
        raise HTTPException(404, "Tracking resource unavailable")
    d = device_for(db, device_id, lock=True)
    if d.status == "revoked":
        raise HTTPException(409, "A revoked tracker cannot be paired")
    from app.ilms.hardware_registry_models import HardwareRegistry
    registry = db.get(HardwareRegistry, d.id)
    if registry and (d.status != "active" or registry.claimed_by != actor.user_id):
        raise HTTPException(409, "Claim and activate this collar before pairing it")
    if animal is not None:
        identified = db.scalar(select(IlmsAnimalIdentifier.id).where(
            IlmsAnimalIdentifier.animal_id == animal.id, IlmsAnimalIdentifier.active.is_(True)).limit(1))
        if animal.kind != "individual" or animal.status != "active" or not identified:
            raise HTTPException(422, "Animal association requires active individually identified livestock")
    if body.site_name and "site-events" not in d.capabilities:
        raise HTTPException(422, "Site association requires site-event support")
    at = now()
    if old := current_association(db, d.id, lock=True):
        if old.animal_id == body.animal_id and old.site_name == body.site_name:
            return association_view(old)
        old.ended_at = at
        db.flush()
    candidate = TrackerAssociation(device_id=d.id, farm_id=farm.id, animal_id=body.animal_id,
                                   site_name=body.site_name, assigned_by=actor.user_id, started_at=at)
    db.add(candidate)
    local_audit(db, actor, "tracker_device", d.id, "association_changed", at)
    commit(db)
    return association_view(candidate)


@router.delete("/devices/{device_id}/association", status_code=204)
def disassociate(device_id: UUID, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = device_for(db, device_id, lock=True)
    authorize(db, actor, farm_for(db, d.farm_id), owner_only=True)
    if a := current_association(db, device_id, lock=True):
        a.ended_at = now()
        local_audit(db, actor, "tracker_device", d.id, "association_ended", a.ended_at)
        commit(db)
    return Response(status_code=204)


@router.get("/devices/{device_id}/associations")
def associations(device_id: UUID, response: Response, limit: LIMIT = 50, before: datetime | None = None,
                 actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = device_for(db, device_id)
    authorize(db, actor, farm_for(db, d.farm_id), precise=True)
    cache_private(response)
    q = select(TrackerAssociation).where(TrackerAssociation.device_id == d.id)
    if before:
        if not before.tzinfo:
            raise HTTPException(422, "Use a timezone-aware timestamp")
        q = q.where(TrackerAssociation.started_at < before)
    rows = list(db.scalars(q.order_by(TrackerAssociation.started_at.desc()).limit(limit+1)))
    return {"items": [association_view(row) for row in rows[:limit]],
            "next_before": rows[limit-1].started_at if len(rows) > limit else None}


def event_view(e: TrackerEvent):
    return {"cursor": e.id, "id": e.event_id, "association_id": e.association_id,
            "kind": e.kind, "at": e.observed_at, "received_at": e.received_at,
            "latitude": e.latitude, "longitude": e.longitude, "accuracy_m": e.accuracy_m,
            "battery": e.battery, "speed_mps": e.speed_mps, "heading_deg": e.heading_deg,
            "altitude_m": e.altitude_m, "satellites": e.satellites}


def latest_event(db, device_id, association_id, *, kinds=None, battery=False):
    q = select(TrackerEvent).where(TrackerEvent.device_id == device_id,
                                  TrackerEvent.association_id == association_id)
    if kinds:
        q = q.where(TrackerEvent.kind.in_(kinds))
    if battery:
        q = q.where(TrackerEvent.battery.is_not(None))
    return db.scalar(q.order_by(TrackerEvent.observed_at.desc(), TrackerEvent.id.desc()).limit(1))


def _queue_fence_config(db,device,actor):
    from app.ilms.hardware_api import queue_geofence_config
    queue_geofence_config(db,device,actor)


def _fence_device(device,farm):
    if not farm.active or "coordinates" not in device.capabilities or device.status=="revoked":
        raise HTTPException(422,"This tracker does not support active coordinate monitoring")


def _new_fence(db,farm_id,body,at):
    fence=Geofence(farm_id=farm_id,updated_at=at,**body.model_dump(mode="json",exclude={"farm_id"}))
    db.add(fence)
    db.flush()
    return fence


@router.put("/devices/{device_id}/safe-zone")
def save_zone(device_id: UUID, body: ZoneInput, response: Response, actor: Actor = Depends(get_actor),
              db: Session = Depends(get_db)):
    """Backwards-compatible, device-specific geometry; never edits a shared fence."""
    d=device_for(db,device_id,lock=True)
    farm=farm_for(db,d.farm_id)
    authorize(db,actor,farm,owner_only=True)
    _fence_device(d,farm)
    cache_private(response)
    at=now()
    fence=_new_fence(db,d.farm_id,body,at)
    assign_zone(db,d,fence,at)
    _queue_fence_config(db,d,actor)
    local_audit(db,actor,"tracker_device",d.id,"safe_zone_changed",at)
    result=fence_view(fence,db.get(TrackerZone,d.id))
    commit(db)
    return result


@router.delete("/devices/{device_id}/safe-zone",status_code=204)
def remove_zone(device_id: UUID, actor: Actor=Depends(get_actor), db: Session=Depends(get_db)):
    d=device_for(db,device_id,lock=True)
    authorize(db,actor,farm_for(db,d.farm_id),owner_only=True)
    at=now()
    if assign_zone(db,d,None,at):
        _queue_fence_config(db,d,actor)
        local_audit(db,actor,"tracker_device",d.id,"safe_zone_removed",at)
        commit(db)
    return Response(status_code=204,headers={"Cache-Control":"private, no-store"})


@router.get("/geofences")
def geofences(response: Response, farm_id: UUID|None=None, limit: LIMIT=50, offset: int=Query(0,ge=0,le=10_000),
              actor: Actor=Depends(get_actor), db: Session=Depends(get_db)):
    cache_private(response)
    if actor.role!="farmer":
        raise HTTPException(403,"Geofence library is restricted to farm owners")
    if farm_id:
        authorize(db,actor,farm_for(db,farm_id),owner_only=True)
    q=select(Geofence).join(IlmsFarm).where(IlmsFarm.owner_id==actor.user_id,IlmsFarm.active.is_(True))
    if farm_id:
        q=q.where(Geofence.farm_id==farm_id)
    rows=db.scalars(q.order_by(Geofence.updated_at.desc(),Geofence.id).offset(offset).limit(limit+1)).all()
    return {"items":[fence_view(fence) for fence in rows[:limit]],"next_offset":offset+limit if len(rows)>limit else None}


@router.post("/geofences",status_code=201)
def create_geofence(body: LibraryZoneInput,response:Response,actor:Actor=Depends(get_actor),db:Session=Depends(get_db)):
    farm=farm_for(db,body.farm_id)
    authorize(db,actor,farm,owner_only=True)
    if not farm.active:
        raise HTTPException(422,"Choose an active farm")
    cache_private(response)
    at=now()
    fence=_new_fence(db,farm.id,body,at)
    local_audit(db,actor,"geofence",fence.id,"geofence_created",at)
    result=fence_view(fence)
    commit(db)
    return result


@router.patch("/geofences/{fence_id}")
def edit_geofence(fence_id:UUID,body:ZoneInput,response:Response,actor:Actor=Depends(get_actor),db:Session=Depends(get_db)):
    fence=db.scalar(select(Geofence).where(Geofence.id==fence_id).with_for_update())
    if fence is None:
        raise HTTPException(404,"Tracking resource unavailable")
    farm=farm_for(db,fence.farm_id)
    authorize(db,actor,farm,owner_only=True)
    if not farm.active:
        raise HTTPException(422,"Choose an active farm")
    cache_private(response)
    devices=db.scalars(select(TrackerDevice).join(TrackerZone).where(TrackerZone.fence_id==fence.id)
                       .order_by(TrackerDevice.id).with_for_update(of=TrackerDevice)).all()
    values=body.model_dump(mode="json")
    if all(getattr(fence,key)==value for key,value in values.items()):
        return fence_view(fence)
    at=now()
    for key,value in values.items():
        setattr(fence,key,value)
    fence.version+=1
    fence.updated_at=at
    db.flush()
    for d in devices:
        # Legacy per-device writes and unassignments need not lock the shared
        # fence. Confirm assignment after acquiring the device lock.
        assigned=db.get(TrackerZone,d.id)
        if assigned and assigned.fence_id==fence.id:
            _queue_fence_config(db,d,actor)
    local_audit(db,actor,"geofence",fence.id,"geofence_updated",at)
    result=fence_view(fence)
    commit(db)
    return result


@router.get("/devices/{device_id}/geofence")
def device_geofence(device_id:UUID,response:Response,actor:Actor=Depends(get_actor),db:Session=Depends(get_db)):
    d=device_for(db,device_id)
    authorize(db,actor,farm_for(db,d.farm_id),precise=True)
    cache_private(response)
    assignment,fence=current_zone(db,d.id)
    return {"geofence":fence_view(fence,assignment),"state":state_view(db,d,current_association(db,d.id),now())}


@router.put("/devices/{device_id}/geofence")
def change_device_geofence(device_id:UUID,body:ZoneAssignmentInput,response:Response,
                           actor:Actor=Depends(get_actor),db:Session=Depends(get_db)):
    # Consistent fence -> tracker lock order for shared edits/assignments.
    preview=device_for(db,device_id)
    farm=farm_for(db,preview.farm_id)
    authorize(db,actor,farm,owner_only=True)
    fence=db.scalar(select(Geofence).where(Geofence.id==body.fence_id,Geofence.farm_id==farm.id).with_for_update()) if body.fence_id else None
    if body.fence_id and fence is None:
        raise HTTPException(404,"Tracking resource unavailable")
    d=device_for(db,device_id,lock=True)
    if fence:
        _fence_device(d,farm)
    cache_private(response)
    at=now()
    changed=assign_zone(db,d,fence,at)
    if changed:
        _queue_fence_config(db,d,actor)
        local_audit(db,actor,"tracker_device",d.id,"geofence_assigned" if fence else "geofence_unassigned",at)
        result=fence_view(fence,db.get(TrackerZone,d.id))
        commit(db)
        return {"geofence":result}
    return {"geofence":fence_view(fence,db.get(TrackerZone,d.id))}


def _fence_history(q,model,db,limit,before):
    if before is not None:
        q=q.where(model.id<before)
    rows=db.scalars(q.order_by(model.id.desc()).limit(limit+1)).all()
    return rows[:limit],rows[limit-1].id if len(rows)>limit else None


@router.get("/devices/{device_id}/geofence-events")
def fence_history(device_id:UUID,response:Response,limit:LIMIT=50,before:int|None=Query(None,ge=1),
                  actor:Actor=Depends(get_actor),db:Session=Depends(get_db)):
    d=device_for(db,device_id)
    authorize(db,actor,farm_for(db,d.farm_id),precise=True)
    cache_private(response)
    rows,cursor=_fence_history(select(FenceTransition).where(FenceTransition.device_id==d.id),FenceTransition,db,limit,before)
    return {"items":[{key:getattr(row,key) for key in (
        "id","association_id","fence_id","version","direction","occurred_at","latitude","longitude",
        "accuracy_m","signed_distance_m","alert_id","cloud_event_id")} for row in rows],"next_before":cursor}


@router.get("/devices/{device_id}/local-events")
def local_fence_history(device_id:UUID,response:Response,limit:LIMIT=50,before:int|None=Query(None,ge=1),
                        actor:Actor=Depends(get_actor),db:Session=Depends(get_db)):
    d=device_for(db,device_id)
    authorize(db,actor,farm_for(db,d.farm_id),owner_only=True)
    cache_private(response)
    rows,cursor=_fence_history(select(LocalFenceEvent).where(LocalFenceEvent.device_id==d.id),LocalFenceEvent,db,limit,before)
    return {"items":[{key:getattr(row,key) for key in (
        "id","association_id","local_event_id","reported_fence_id","version","direction","occurred_at","received_at",
        "latitude","longitude","accuracy_m","reported_distance_m","buffered","status","transition_id")} for row in rows],"next_before":cursor}


@router.get("/devices/{device_id}/latest")
def latest(device_id: UUID, response: Response, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = device_for(db, device_id)
    farm = farm_for(db, d.farm_id)
    authorize(db, actor, farm, precise=True)
    cache_private(response)
    a = current_association(db, d.id)
    cursor = db.scalar(select(TrackerEvent.id).where(TrackerEvent.device_id == d.id).order_by(TrackerEvent.id.desc()).limit(1))
    at = now()
    assignment, fence = current_zone(db, d.id)
    view = {**device_view(d, a), "position": None, "battery": None, "status_as_of": at,
            "connection": "unknown", "freshness": "unavailable", "last_received_at": None,
            "safe_zone": fence_view(fence, assignment), "geofence_state": state_view(db, d, a, at), "cursor": cursor or 0}
    if a is None:
        return view
    rec = latest_event(db, d.id, a.id)
    pos = latest_event(db, d.id, a.id, kinds=("position",))
    bat = latest_event(db, d.id, a.id, battery=True) if "battery" in d.capabilities else None
    conn = latest_event(db, d.id, a.id, kinds=("offline", "reconnected")) if "connectivity" in d.capabilities else None
    freshness = "unknown"
    if pos and d.stale_after_seconds:
        freshness = "stale" if at - pos.observed_at > timedelta(seconds=d.stale_after_seconds) else "recent"
    fresh_report = bool(rec and d.stale_after_seconds and at - rec.observed_at <= timedelta(seconds=d.stale_after_seconds))
    connection = ("offline" if conn and conn.kind == "offline" and rec and
                  conn.observed_at >= rec.observed_at else "reporting" if fresh_report else "unknown")
    if d.status != "active":
        connection, freshness = "unknown", "stale" if pos else "unavailable"
    return {**view, "position": event_view(pos) if pos else None, "battery": bat.battery if bat else None,
            "battery_observed_at": bat.observed_at if bat else None, "connection": connection,
            "freshness": freshness if pos else "unavailable", "last_received_at": rec.received_at if rec else None}


@router.get("/devices/{device_id}/history")
def history(device_id: UUID, response: Response, limit: LIMIT = 50, before: int | None = Query(None, ge=1),
            actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    d = device_for(db, device_id)
    authorize(db, actor, farm_for(db, d.farm_id), precise=True)
    cache_private(response)
    q = select(TrackerEvent).where(TrackerEvent.device_id == d.id)
    if before is not None:
        q = q.where(TrackerEvent.id < before)
    rows = list(db.scalars(q.order_by(TrackerEvent.id.desc()).limit(limit+1)))
    return {"items": [event_view(row) for row in rows[:limit]],
            "next_before": rows[limit-1].id if len(rows) > limit else None}


@router.get("/devices/{device_id}/updates")
def updates(device_id: UUID, response: Response, after: int = Query(0, ge=0), limit: LIMIT = 50,
            actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    """Controlled polling: durable cursor, with current authorization rechecked per request."""
    d = device_for(db, device_id)
    authorize(db, actor, farm_for(db, d.farm_id), precise=True)
    cache_private(response)
    rows = list(db.scalars(select(TrackerEvent).where(TrackerEvent.device_id == d.id, TrackerEvent.id > after)
                           .order_by(TrackerEvent.id).limit(limit+1)))
    if rows:
        signals = list(db.scalars(select(TrackerSignal).where(TrackerSignal.device_id == d.id,
                                  TrackerSignal.source_event_id.in_([row.id for row in rows[:limit]]))))
    else:
        signals = []
    return {"items": [event_view(row) for row in rows[:limit]],
            "signals": [{"id": s.id, "kind": s.kind, "at": s.occurred_at, "event_cursor": s.source_event_id} for s in signals],
            "after": rows[min(len(rows), limit)-1].id if rows else after, "more": len(rows) > limit}


@router.post("/devices/{device_id}/telemetry", openapi_extra={"requestBody": {
    "required": True, "content": {"application/json": {"schema": TelemetryInput.model_json_schema()}},
}})
def ingest(device_id: UUID, response: Response, body: TelemetryInput = Depends(parse_telemetry),
           credential: HTTPAuthorizationCredentials | None = Depends(auth_device), db: Session = Depends(get_db)):
    cache_private(response)
    token = credential.credentials if credential and credential.scheme.lower() == "bearer" else ""
    auth_error = HTTPException(401, "Invalid tracker credential", headers={"WWW-Authenticate": "Bearer"})
    if not 32 <= len(token) <= 120:
        raise auth_error
    candidate_digest = digest(token)
    d = db.scalar(select(TrackerDevice).where(TrackerDevice.id == device_id).with_for_update())
    if not compare_digest(candidate_digest, d.credential_digest if d and d.credential_digest else "0"*64) or not d or d.status != "active":
        raise auth_error
    from app.ilms.hardware_registry_models import HardwareRegistry
    registry = db.get(HardwareRegistry, d.id)
    if registry and registry.claimed_by != farm_for(db, d.farm_id).owner_id:
        raise auth_error

    at = now()
    if d.rate_since is None or at - d.rate_since >= timedelta(minutes=1):
        d.rate_since, d.rate_hits = at, 0
    if d.rate_hits >= RATE_LIMIT:
        raise HTTPException(429, "Tracker telemetry rate limit exceeded", headers={"Retry-After": "60"})
    d.rate_hits += 1

    def reject(code: int, detail: str):
        commit(db)  # Keep the authenticated attempt in the durable safety budget.
        raise HTTPException(code, detail)

    observed = body.observed_at.astimezone(timezone.utc)
    optional_new = {"speed_mps", "heading_deg", "altitude_m", "satellites"}
    canonical = body.model_copy(update={"observed_at": observed}).model_dump_json(
        exclude={key for key in optional_new if getattr(body, key) is None})
    fingerprint = digest(canonical)
    old = db.scalar(select(TrackerEvent).where(TrackerEvent.device_id == device_id, TrackerEvent.event_id == body.event_id))
    if old is not None:
        if not compare_digest(old.payload_digest, fingerprint):
            reject(409, "Event identity already exists with different content")
        result = {"accepted": True, "duplicate": True, "cursor": old.id}
        commit(db)
        return result

    if observed < at-EVENT_AGE or observed > at+FUTURE_SKEW:
        reject(422, "Event outside the permitted timestamp window")
    if CAPABILITY[body.kind] not in d.capabilities or (body.battery is not None and "battery" not in d.capabilities):
        reject(422, "Event type or field not supported by this tracker")
    a = db.scalar(select(TrackerAssociation).where(
        TrackerAssociation.device_id == d.id, TrackerAssociation.started_at <= observed,
        (TrackerAssociation.ended_at.is_(None) | (TrackerAssociation.ended_at > observed)),
    ).order_by(TrackerAssociation.started_at.desc()).limit(1).with_for_update())
    if a is None:
        reject(409, "No applicable tracker association at the event timestamp")
    if not farm_for(db, a.farm_id).active:
        reject(409, "Farm is no longer active")
    if a.site_name and body.kind in ("position", "boundary-exit"):
        reject(422, "Site association does not accept animal position events")
    if a.animal_id and body.kind in ("gate-entry", "gate-exit"):
        reject(422, "Gate events require a configured site association")
    if a.animal_id and a.ended_at is None:
        animal = db.get(IlmsAnimal, a.animal_id)
        if animal is None or animal.status != "active" or animal.farm_id != a.farm_id:
            reject(409, "Current tracker association is no longer authorized")

    event = TrackerEvent(device_id=d.id, association_id=a.id, event_id=body.event_id,
                         payload_digest=fingerprint, kind=body.kind, observed_at=observed, received_at=at,
                         latitude=body.latitude, longitude=body.longitude, accuracy_m=body.accuracy_m,
                         battery=body.battery, speed_mps=body.speed_mps,
                         heading_deg=body.heading_deg, altitude_m=body.altitude_m, satellites=body.satellites)
    db.add(event)
    db.flush()
    if body.kind == "position":
        transition = evaluate_fix(db,d,a,event)
        if transition is not None:
            persist_signal(db,d,a,event,"safe-zone-"+transition.direction,notify_owner=False)
    elif body.kind not in ("battery",):
        # A generic legacy boundary report lacks a fence/version identity.
        # Preserve raw activity, but a configured fence uses canonical alerts.
        _, fence = current_zone(db,d.id) if body.kind=="boundary-exit" else (None,None)
        persist_signal(db,d,a,event,body.kind,notify_owner=not (fence and fence.enabled))
    result = {"accepted": True, "duplicate": False, "cursor": event.id}
    commit(db)
    return result


def persist_signal(db: Session, d: TrackerDevice, a: TrackerAssociation, event: TrackerEvent, kind: str, *, notify_owner: bool=True):
    """Store supported events; coalesce repeated live notifications per assignment and kind."""
    from app.ilms.comms.notifications import notify

    db.add(TrackerSignal(device_id=d.id, source_event_id=event.id, kind=kind, occurred_at=event.observed_at))
    if not notify_owner or a.ended_at is not None or event.received_at - event.observed_at > timedelta(minutes=15):
        return
    older = db.scalar(select(TrackerSignal.id).join(TrackerEvent, TrackerEvent.id == TrackerSignal.source_event_id)
                      .where(TrackerSignal.device_id == d.id, TrackerSignal.kind == kind, TrackerSignal.source_event_id != event.id,
                             TrackerEvent.association_id == a.id,
                             TrackerEvent.observed_at >= event.observed_at - timedelta(minutes=10))
                      .limit(1))
    if older is not None:
        return
    from app.ilms.hardware_api import allows_alert, native_record

    is_native = bool(native_record(db, d))
    if is_native and not allows_alert(db, d.id, kind):
        return
    owner = farm_for(db, a.farm_id).owner_id
    notify(db, owner, "livestock_security", "Tracker activity recorded",
           "Review the reported activity in your tracking workspace.",
           resource_type="tracking_device", resource_id=d.id, event_key=f"gps:{event.id}:{kind}", external=not is_native)


@router.put("/farms/{farm_id}/security-grants")
def grant_security(farm_id: UUID, body: GrantInput, actor: Actor = Depends(get_actor),
                   db: Session = Depends(get_db)):
    farm = farm_for(db, farm_id, lock=True)
    authorize(db, actor, farm, administration=True)
    if not actor.can("manage-permissions", farm.district):
        raise HTTPException(403, "Permission management required")
    candidate = db.execute(select(User, Profile).join(Profile, Profile.user_id == User.id)
                           .where(User.id == body.officer_id)).first()
    if candidate is None or candidate[0].status != AccountStatus.ACTIVE or candidate[1].role != "security":
        raise HTTPException(422, "A current livestock security officer is required")
    scope = db.scalar(select(ScopeGrant.user_id).where(
        ScopeGrant.user_id == body.officer_id, ScopeGrant.permission == "review-incidents",
        ScopeGrant.district == farm.district, ScopeGrant.revoked_at.is_(None),
    ))
    if candidate[1].district != farm.district and scope is None:
        raise HTTPException(422, "Officer is not authorized for this district")
    at = now()
    db.merge(TrackingGrant(farm_id=farm.id, officer_id=body.officer_id, precise=body.precise,
                           granted_by=actor.user_id, granted_at=at, revoked_at=None))
    local_audit(db, actor, "tracking_farm", farm.id, "precision_granted" if body.precise else "case_access_granted", at)
    audit(db, actor, "tracking.officer_scope_assigned", "tracking_farm", farm.id,
          context={"officer_id": str(body.officer_id), "precise": body.precise})
    commit(db)
    return {"officer_id": body.officer_id, "precise": body.precise}


@router.delete("/farms/{farm_id}/security-grants/{officer_id}", status_code=204)
def revoke_security(farm_id: UUID, officer_id: UUID, actor: Actor = Depends(get_actor),
                    db: Session = Depends(get_db)):
    farm = farm_for(db, farm_id, lock=True)
    authorize(db, actor, farm, administration=True)
    if not actor.can("manage-permissions", farm.district):
        raise HTTPException(403, "Permission management required")
    record = db.get(TrackingGrant, (farm.id, officer_id))
    if record and record.revoked_at is None:
        record.revoked_at = now()
        local_audit(db, actor, "tracking_farm", farm.id, "access_revoked", record.revoked_at)
        audit(db, actor, "tracking.officer_scope_revoked", "tracking_farm", farm.id,
              context={"officer_id": str(officer_id)})
        commit(db)
    return Response(status_code=204)


def incident_view(row: SecurityIncident):
    return {"id": row.id, "farm_id": row.farm_id, "animal_id": row.animal_id, "kind": row.kind,
            "quantity": row.quantity, "status": row.status, "observed_at": row.observed_at,
            "reported_at": row.reported_at, "updated_at": row.updated_at}


@router.post("/incidents", status_code=201)
def report_incident(body: IncidentInput, response: Response, actor: Actor = Depends(get_actor),
                    db: Session = Depends(get_db)):
    from app.ilms.comms.notifications import notify
    from app.ilms.trade import reconcile_animal_listings

    initial = animal_for(db, body.animal_id)
    farm = farm_for(db, initial.farm_id, lock=True)
    authorize(db, actor, farm, owner_only=True)
    animal = animal_for(db, initial.id, lock=True)
    count = (1 if animal.kind == "individual" else animal.unidentified_count)
    if animal.farm_id != farm.id or animal.status != "active" or body.quantity > count:
        raise HTTPException(422, "Reported count exceeds active identified or uncounted livestock")
    at = now()
    if body.observed_at > at + FUTURE_SKEW:
        raise HTTPException(422, "Incident time cannot be in the future")
    already = db.scalar(select(SecurityIncident.id).where(
        SecurityIncident.animal_id == animal.id, SecurityIncident.status.in_(UNRESOLVED)))
    if already:
        raise HTTPException(409, "Update the existing incident instead of filing a duplicate")
    record = SecurityIncident(id=uuid4(), farm_id=farm.id, animal_id=animal.id, reported_by=actor.user_id,
                              kind=body.kind, quantity=body.quantity, status="reported",
                              observed_at=body.observed_at, reported_at=at, updated_at=at)
    db.add(record)
    local_audit(db, actor, "tracking_incident", record.id, "reported", at, body.note)
    reconcile_animal_listings(db, animal.id, 0)
    grants = db.scalars(select(TrackingGrant).where(TrackingGrant.farm_id == farm.id, TrackingGrant.revoked_at.is_(None)))
    for grant in grants:
        recipient = db.execute(select(User, Profile).join(Profile, Profile.user_id == User.id)
                               .where(User.id == grant.officer_id)).first()
        if not recipient or recipient[0].status != AccountStatus.ACTIVE or recipient[1].role != "security":
            continue
        in_scope = (recipient[1].district == farm.district or db.scalar(select(ScopeGrant.user_id).where(
            ScopeGrant.user_id == grant.officer_id, ScopeGrant.permission == "review-incidents",
            ScopeGrant.district == farm.district, ScopeGrant.revoked_at.is_(None))) is not None)
        if in_scope:
            notify(db, grant.officer_id, "livestock_security", "Livestock incident reported",
                   "Review the report in the livestock security workspace.", resource_type="tracking_incident",
                   resource_id=record.id, event_key=f"incident:{record.id}:reported")
    commit(db)
    cache_private(response)
    return incident_view(record)


@router.get("/farms/{farm_id}/incidents")
def incidents(farm_id: UUID, response: Response, limit: LIMIT = 50, before: datetime | None = None,
              actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    authorize(db, actor, farm_for(db, farm_id))
    cache_private(response)
    q = select(SecurityIncident).where(SecurityIncident.farm_id == farm_id)
    if before:
        if before.tzinfo is None:
            raise HTTPException(422, "Use a timezone-aware timestamp")
        q = q.where(SecurityIncident.reported_at < before)
    rows = list(db.scalars(q.order_by(SecurityIncident.reported_at.desc(), SecurityIncident.id).limit(limit+1)))
    return {"items": [incident_view(row) for row in rows[:limit]],
            "next_before": rows[limit-1].reported_at if len(rows) > limit else None}


@router.get("/incidents/{incident_id}")
def incident(incident_id: UUID, response: Response, after: int = Query(0, ge=0), limit: LIMIT = 50,
             actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    i = db.get(SecurityIncident, incident_id)
    if i is None:
        raise HTTPException(404, "Tracking resource unavailable")
    authorize(db, actor, farm_for(db, i.farm_id))
    cache_private(response)
    timeline = list(db.scalars(select(TrackerAudit).where(TrackerAudit.resource_type == "tracking_incident",
                                TrackerAudit.resource_id == i.id, TrackerAudit.id > after)
                                .order_by(TrackerAudit.id).limit(limit+1)))
    # No structured location fields are stored in case notes or returned here.
    return {**incident_view(i), "timeline": [{"id": row.id, "actor_id": row.actor_id, "action": row.action,
            "note": row.note, "at": row.at} for row in timeline[:limit]],
            "next_after": timeline[limit-1].id if len(timeline) > limit else None}


TRANSITIONS = {
    "review": ({"reported", "follow_up"}, "under_review"),
    "follow_up": ({"under_review"}, "follow_up"),
    "close_unresolved": ({"under_review", "follow_up"}, "closed_unresolved"),
    "reopen": ({"closed_unresolved", "withdrawn"}, "reported"),
    "recover": (set(UNRESOLVED), "recovered"),
    "confirm_loss": ({"under_review", "follow_up", "confirmed_theft"}, "confirmed_loss"),
    "confirm_theft": ({"under_review", "follow_up"}, "confirmed_theft"),
    "withdraw": ({"reported", "under_review", "follow_up"}, "withdrawn"),
}


@router.patch("/incidents/{incident_id}")
def update_incident(incident_id: UUID, body: IncidentUpdateInput, response: Response,
                    actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    from decimal import Decimal
    from zoneinfo import ZoneInfo

    from app.ilms.comms.notifications import notify
    from app.ilms.trade import reconcile_animal_listings

    i = db.get(SecurityIncident, incident_id)
    if i is None:
        raise HTTPException(404, "Tracking resource unavailable")
    farm = farm_for(db, i.farm_id, lock=True)
    authorize(db, actor, farm)
    animal = animal_for(db, i.animal_id, lock=True)
    i = db.scalar(select(SecurityIncident).where(SecurityIncident.id == incident_id).with_for_update()
                  .execution_options(populate_existing=True))
    at = now()
    if body.action != "note":
        if actor.role != "security" and body.action not in {"recover", "withdraw", "reopen"}:
            raise HTTPException(403, "This decision requires an assigned livestock security officer")
        permitted, target = TRANSITIONS[body.action]
        if i.status not in permitted:
            raise HTTPException(409, "This incident cannot enter the requested state")
        if animal.farm_id != farm.id or animal.status != "active":
            raise HTTPException(409, "Use the audited livestock inventory workflow for inactive livestock")
        if body.action == "reopen":
            other = db.scalar(select(SecurityIncident.id).where(
                SecurityIncident.animal_id == i.animal_id, SecurityIncident.id != i.id,
                SecurityIncident.status.in_(UNRESOLVED)))
            if other:
                raise HTTPException(409, "Another unresolved incident already exists")
            reconcile_animal_listings(db, animal.id, 0)
        if body.action == "confirm_loss":
            if animal.kind == "individual":
                if i.quantity != 1:
                    raise HTTPException(409, "Count no longer matches the affected animal")
                animal.status = "lost"
                close_animal_pairing(db, animal.id, at)
                remaining = 0
            else:
                if i.quantity > animal.unidentified_count:
                    raise HTTPException(409, "Count no longer matches the affected group")
                animal.unidentified_count -= i.quantity
                remaining = animal.unidentified_count
            db.add(IlmsFarmRecord(farm_id=farm.id, animal_id=animal.id, actor_id=actor.user_id,
                                  activity="confirmed_loss", effective_on=at.astimezone(ZoneInfo("Africa/Lagos")).date(),
                                  quantity=Decimal(i.quantity), population_delta=-i.quantity,
                                  unit="head", note="Confirmed livestock security loss.",
                                  attributes={"source_incident_id": str(i.id)}))
            # Existing listings stay paused; ownership action must re-review availability.
            reconcile_animal_listings(db, animal.id, remaining)
        i.status = target
    i.updated_at = at
    local_audit(db, actor, "tracking_incident", i.id, body.action, at, body.note)
    if actor.user_id != farm.owner_id:
        notify(db, farm.owner_id, "livestock_security", "Livestock incident updated",
               "An authorized officer updated your report.", resource_type="tracking_incident",
               resource_id=i.id, event_key=f"incident:{i.id}:{at.isoformat()}")
    commit(db)
    cache_private(response)
    return incident_view(i)


def incident_file_access(db: Session, actor: Actor, incident_id: UUID, *, write: bool = False) -> bool:
    i = db.get(SecurityIncident, incident_id)
    if not i:
        return False
    try:
        authorize(db, actor, farm_for(db, i.farm_id), owner_only=write)
        return True
    except HTTPException:
        return False
