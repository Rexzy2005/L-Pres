"""Native cloud evaluation and collar-local geofence reconciliation.

All mutations are transaction-local. The caller serializes work on the tracker
device row, uses the authenticated association for the event time, and commits.
"""
from datetime import datetime, timedelta, timezone
from hashlib import sha256
from hmac import compare_digest
from uuid import UUID

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ilms.gps_geometry import classify, signed_distance
from app.ilms.gps_models import FenceAssignmentLog, FenceState, FenceTransition, Geofence, LocalFenceEvent, TrackerZone
from app.ilms.gps_schemas import LocalZoneEventInput
from app.ilms.records_models import IlmsFarm

MATCH_WINDOW=timedelta(minutes=2)
NOTIFY_AGE=timedelta(minutes=15)
ACCEPT_DELAY=timedelta(days=7)
FUTURE_SKEW=timedelta(minutes=5)

def current_zone(db,device_id):
    assignment=db.get(TrackerZone,device_id)
    if assignment is None:
        return None,None
    return assignment,db.get(Geofence,assignment.fence_id)

def fence_view(fence,assignment=None):
    if not fence:
        return None
    result={name:getattr(fence,name) for name in (
        "id","farm_id","name","description","shape","latitude","longitude","radius_m",
        "boundary","enabled","tolerance_m","confirm_fixes","version","updated_at"
    )}
    if assignment:
        result["assigned_at"]=assignment.assigned_at
        result["updated_at"]=max(result["updated_at"],assignment.assigned_at)
    return result

def current_zone_payload(db,device_id):
    """Configuration-ready geometry for the currently assigned fence."""
    assignment,fence=current_zone(db,device_id)
    if not fence:
        return None
    result={"id":str(fence.id),"version":fence.version,"name":fence.name,"type":fence.shape,
            "enabled":fence.enabled,"tolerance_m":fence.tolerance_m,"confirm_fixes":fence.confirm_fixes}
    if fence.shape=="circle":
        result.update(center_lat=fence.latitude,center_lon=fence.longitude,radius_m=fence.radius_m)
    else:
        result["boundary"]=fence.boundary
    return result

def assign_zone(db,device,fence,at):
    """Swap the active projection while retaining its historical interval."""
    old=db.get(TrackerZone,device.id)
    if old and fence and old.fence_id==fence.id or old is None and fence is None:
        return False
    if old:
        prior=db.scalar(select(FenceAssignmentLog).where(
            FenceAssignmentLog.device_id==device.id,FenceAssignmentLog.ended_at.is_(None)).with_for_update())
        if prior:
            prior.ended_at=at
    if fence is None:
        db.delete(old)
    elif old:
        old.fence_id,old.assigned_at=fence.id,at
    else:
        db.add(TrackerZone(device_id=device.id,fence_id=fence.id,assigned_at=at))
    previous=db.get(FenceState,device.id)
    if previous:
        db.delete(previous)
    db.flush()
    if fence is not None:
        db.add(FenceAssignmentLog(device_id=device.id,fence_id=fence.id,assigned_at=at))
    db.flush()
    return True

def state_view(db,device,association,at):
    assignment,fence=current_zone(db,device.id)
    if not assignment or not fence or not fence.enabled or not association:
        return None
    state=db.get(FenceState,device.id)
    if not _same_state(state,association,fence,assignment):
        return {"confirmed":"unknown","relation":None,"version":fence.version,"freshness":"unavailable"}
    freshness=("unknown" if not device.stale_after_seconds else
               "stale" if at-state.evaluated_at>timedelta(seconds=device.stale_after_seconds) else "recent")
    if device.status!="active":
        freshness="stale"
    return {"confirmed":state.confirmed,"candidate":state.candidate,"consecutive_fixes":state.consecutive,
            "relation":state.relation,"signed_distance_m":state.signed_distance_m,
            "effective_tolerance_m":state.effective_tolerance_m,"last_evaluated_at":state.evaluated_at,
            "last_transition_at":state.transition_at,"freshness":freshness,"version":state.version}

def _same_state(state,association,fence,assignment):
    return (state is not None and state.association_id==association.id and state.fence_id==fence.id and
            state.version==fence.version and state.evaluated_at>=max(assignment.assigned_at,fence.updated_at))

def _in_effect(assignment,fence,association,at):
    return (assignment and fence and fence.enabled and association.ended_at is None and
            at>=max(assignment.assigned_at,fence.updated_at,association.started_at))

def _match(db,device,association,fence,direction,at,source):
    # Match distinct source streams, not just timestamps. An intervening
    # opposite transition separates independently recorded crossings.
    base=(FenceTransition.device_id==device.id,FenceTransition.association_id==association.id,
          FenceTransition.fence_id==fence.id,FenceTransition.version==fence.version)
    q=select(FenceTransition).where(*base,FenceTransition.direction==direction,
        FenceTransition.occurred_at.between(at-MATCH_WINDOW,at+MATCH_WINDOW))
    if source=="cloud":
        q=q.where(FenceTransition.cloud_event_id.is_(None),FenceTransition.id.in_(select(
            LocalFenceEvent.transition_id).where(LocalFenceEvent.transition_id.is_not(None))))
    else:
        q=q.where(FenceTransition.cloud_event_id.is_not(None),~FenceTransition.id.in_(select(
            LocalFenceEvent.transition_id).where(LocalFenceEvent.transition_id.is_not(None))))
    matches=sorted(db.scalars(q.limit(200)).all(),key=lambda item:abs(item.occurred_at-at))
    for candidate in matches:
        opposite=db.scalar(select(FenceTransition.id).where(*base,FenceTransition.direction!=direction,
            FenceTransition.occurred_at.between(min(at,candidate.occurred_at),max(at,candidate.occurred_at))).limit(1))
        if not opposite:
            return candidate
    return None

def _notify_transition(db,device,association,event,received):
    if (event.alert_id is not None or association.ended_at is not None or received-event.occurred_at>NOTIFY_AGE):
        return
    farm=db.get(IlmsFarm,association.farm_id)
    if not farm or not farm.active or device.status!="active":
        return
    from app.ilms.comms.notifications import notify
    from app.ilms.hardware_api import allows_alert, native_record
    native=native_record(db,device)
    if (not native and event.direction!="exit") or (native and not allows_alert(db,device.id,"safe-zone-"+event.direction)):
        return
    title=("Livestock crossed a configured boundary" if event.direction=="exit" else
           "Livestock returned inside a configured boundary")
    event.alert_id=notify(db,farm.owner_id,"livestock_security",title,
        "Review the latest authorized location in your tracking workspace.",
        resource_type="tracking_device",resource_id=device.id,event_key="geofence:transition:"+str(event.id),
        external=not bool(native))


def fence_distance(db, fence, latitude, longitude):
    if fence.shape == "circle":
        from app.ilms.hardware_spatial import geography_distance
        measured = geography_distance(db, fence.latitude, fence.longitude, latitude, longitude)
        if measured is not None:
            return measured - fence.radius_m
    return signed_distance(fence, latitude, longitude)


def evaluate_fix(db: Session, device, association, event):
    """Update the cloud state and return a canonical transition or None."""
    assignment,fence=current_zone(db,device.id)
    at=event.observed_at
    if (not _in_effect(assignment,fence,association,at) or event.kind!="position" or
        event.latitude is None or event.longitude is None):
        return None
    state=db.get(FenceState,device.id)
    existing=_same_state(state,association,fence,assignment)
    if existing and at<=state.evaluated_at:
        return None # Delayed telemetry belongs to history, never the present.
    distance = fence_distance(db, fence, event.latitude, event.longitude)
    relation,band=classify(distance,event.accuracy_m,fence.tolerance_m)
    if state is None:
        state=FenceState(device_id=device.id)
        db.add(state)
    if not existing:
        state.association_id,state.fence_id,state.version=association.id,fence.id,fence.version
        state.confirmed,state.candidate,state.consecutive,state.transition_at="unknown",None,0,None
    # A long gap invalidates a pending run. A raw gap alone does not mean
    # an animal changed sides of the fence.
    elif device.stale_after_seconds and (at-state.evaluated_at)>timedelta(seconds=device.stale_after_seconds):
        state.candidate,state.consecutive=None,0
    state.evaluated_at,state.signed_distance_m,state.effective_tolerance_m,state.relation=at,distance,band,relation
    if relation is None or relation==state.confirmed:
        state.candidate,state.consecutive=None,0
        return None
    count=state.consecutive+1 if state.candidate==relation else 1
    state.candidate,state.consecutive=relation,count
    if count<fence.confirm_fixes:
        return None
    previous=state.confirmed
    state.confirmed,state.candidate,state.consecutive=relation,None,0
    if previous=="unknown":
        return None # Establish baseline; no crossing was observed.
    state.transition_at=at
    direction="exit" if relation=="outside" else "entry"
    canonical=_match(db,device,association,fence,direction,at,"cloud")
    if canonical:
        canonical.cloud_event_id=event.id
        raw=db.scalar(select(LocalFenceEvent).where(LocalFenceEvent.transition_id==canonical.id))
        if raw:
            raw.status="matched"
    else:
        canonical=FenceTransition(device_id=device.id,association_id=association.id,fence_id=fence.id,
            version=fence.version,direction=direction,cloud_event_id=event.id,occurred_at=at,latitude=event.latitude,
            longitude=event.longitude,accuracy_m=event.accuracy_m,signed_distance_m=distance)
        db.add(canonical)
        db.flush()
    _notify_transition(db,device,association,canonical,event.received_at)
    return canonical

def record_local_boundary(db: Session, device, association, *, local_event_id: str, fence_id: UUID,
                          fence_version: int, transition: str, latitude: float, longitude: float,
                          accuracy_m: float | None, observed_at: datetime, received_at: datetime,
                          buffered: bool=False, reported_distance_m: float | None=None):
    """Authenticate upstream; retain device-local observations and reconcile once."""
    try:
        event=LocalZoneEventInput(local_event_id=local_event_id,fence_id=fence_id,fence_version=fence_version,
            transition=transition,latitude=latitude,longitude=longitude,accuracy_m=accuracy_m,
            observed_at=observed_at,received_at=received_at,buffered=buffered,reported_distance_m=reported_distance_m)
    except ValidationError:
        raise HTTPException(422,"Invalid local geofence event") from None
    at=event.observed_at.astimezone(timezone.utc)
    received=event.received_at.astimezone(timezone.utc)
    fingerprint=sha256(event.model_copy(update={"observed_at":at}).model_dump_json(
        exclude={"received_at","buffered"}).encode()).hexdigest()
    old=db.scalar(select(LocalFenceEvent).where(LocalFenceEvent.device_id==device.id,LocalFenceEvent.local_event_id==event.local_event_id))
    if old:
        if not compare_digest(old.fingerprint,fingerprint):
            raise HTTPException(409,"Local event identity already exists with different content")
        return {"accepted":True,"duplicate":True,"cursor":old.id,"status":old.status,"transition_id":old.transition_id}
    if (at<received-ACCEPT_DELAY or at>received+FUTURE_SKEW or association.device_id!=device.id or
        association.started_at>at or association.ended_at is not None and association.ended_at<=at):
        raise HTTPException(422,"Local event is outside the allowed time or association")
    if device.status!="active" or "boundary" not in device.capabilities or association.animal_id is None:
        raise HTTPException(422,"This device association does not support local boundary events")
    result=LocalFenceEvent(device_id=device.id,association_id=association.id,local_event_id=event.local_event_id,
        reported_fence_id=event.fence_id,version=event.fence_version,direction=event.transition,fingerprint=fingerprint,
        occurred_at=at,received_at=received,latitude=event.latitude,longitude=event.longitude,accuracy_m=event.accuracy_m,
        reported_distance_m=event.reported_distance_m,buffered=event.buffered,status="stale_assignment")
    assignment,fence=current_zone(db,device.id)
    canonical=None
    if fence and fence.id==event.fence_id and event.fence_version!=fence.version:
        result.status="version_mismatch"
    elif _in_effect(assignment,fence,association,at) and fence.id==event.fence_id:
        distance = fence_distance(db, fence, event.latitude, event.longitude)
        relation,_=classify(distance,event.accuracy_m,fence.tolerance_m)
        expected="outside" if event.transition=="exit" else "inside"
        if relation is None:
            result.status="uncertain"
        elif relation!=expected:
            result.status="contradictory"
        else:
            canonical=_match(db,device,association,fence,event.transition,at,"local")
            if canonical:
                result.status="matched"
            else:
                nearby=db.scalars(select(FenceTransition).where(FenceTransition.device_id==device.id,
                    FenceTransition.association_id==association.id,FenceTransition.fence_id==fence.id,
                    FenceTransition.version==fence.version,FenceTransition.direction==event.transition,
                    FenceTransition.occurred_at.between(at-MATCH_WINDOW,at+MATCH_WINDOW)).limit(200)).all()
                for previous in nearby:
                    opposite=db.scalar(select(FenceTransition.id).where(FenceTransition.device_id==device.id,
                        FenceTransition.association_id==association.id,FenceTransition.fence_id==fence.id,
                        FenceTransition.version==fence.version,FenceTransition.direction!=event.transition,
                        FenceTransition.occurred_at.between(min(at,previous.occurred_at),max(at,previous.occurred_at))).limit(1))
                    if not opposite:
                        result.status="duplicate_transition"
                        break
                if result.status!="duplicate_transition":
                    canonical=FenceTransition(device_id=device.id,association_id=association.id,
                        fence_id=fence.id,version=fence.version,direction=event.transition,occurred_at=at,latitude=event.latitude,
                        longitude=event.longitude,accuracy_m=event.accuracy_m,signed_distance_m=distance)
                    db.add(canonical)
                    db.flush()
                    result.status="historical" if received-at>NOTIFY_AGE else "device_only"
            if canonical:
                result.transition_id=canonical.id
                _notify_transition(db,device,association,canonical,received)
    db.add(result)
    db.flush()
    return {"accepted":True,"duplicate":False,"cursor":result.id,"status":result.status,"transition_id":result.transition_id}
