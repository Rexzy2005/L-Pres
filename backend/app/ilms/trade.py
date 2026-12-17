"""Authenticated agricultural exchange and institutional market routes."""
from datetime import datetime, timezone
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from sqlalchemy import and_, insert, or_, select, update
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.ilms.access import Actor, DISTRICTS, audit, get_actor, require
from app.ilms.comms.messaging import grant_conversation
from app.ilms.identity_models import Profile
from app.ilms.records_access import animal_for_actor
from app.ilms.records_models import IlmsAnimal
from app.ilms.records_service import complete_sale
from app.ilms.trade_models import complaints, complaint_updates, engagements, listings, members, organizations
from app.models.user import User
from app.shared.enums import AccountStatus

router = APIRouter(prefix="/trade", tags=["ILMS trade"])
ZERO = Decimal("0")
Resource = Literal["feed", "manure", "livestock"]
Quantity = Annotated[Decimal, Field(gt=0, max_digits=14, decimal_places=2)]
Money = Annotated[Decimal, Field(ge=0, max_digits=15, decimal_places=2)]
Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=150)]
Details = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1200)]

class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

class NewListing(Input):
    title: Short
    resource: Resource
    category: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    unit: Literal["kg","bags","bales","tonnes","head"]
    district: str
    location: Short
    condition: Details
    description: Annotated[str, StringConstraints(max_length=2000)] | None = None
    quantity: Quantity
    asking_price: Money | None = None
    animal_id: UUID | None = None
    photo_id: UUID | None = None
    catalogue_visible: bool = False

class ListingEdit(Input):
    title: Short
    category: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    location: Short
    condition: Details
    description: Annotated[str, StringConstraints(max_length=2000)] | None = None
    quantity: Quantity
    asking_price: Money | None = None
    photo_id: UUID | None = None
    catalogue_visible: bool | None = None

class ListingStatus(Input):
    status: Literal["active","paused","closed","removed"]
    reason: Details | None = None

class EngagementBody(Input):
    quantity: Quantity
    message: Details | None = None

class EngagementStatus(Input):
    status: Literal["accepted","declined","cancelled","completed"]
    terms: Annotated[str, StringConstraints(max_length=1000)] | None = None
    quantity: Quantity | None = None
    amount: Money | None = None
    paid: Money | None = None

class OrganizationBody(Input):
    name: Short
    district: str

class OrgStatus(Input):
    status: Literal["approved","suspended"]
    reason: Details

class Representative(Input):
    user_id: UUID
    active: bool

class ComplaintBody(Input):
    listing_id: UUID
    engagement_id: UUID | None = None
    category: Literal["misleading_listing","unavailable_resource","exchange_disagreement","unsafe_conduct","other"]
    detail: Details

class ComplaintUpdate(Input):
    action: Literal["review","request_reply","resolve","dismiss","reply"]
    note: Details

def now():
    return datetime.now(timezone.utc)

def guard(test, code, message):
    if not test:
        raise HTTPException(code, message)

def row(db, table, key, *, lock=False):
    query = select(table).where(table.c.id == key)
    if lock:
        query = query.with_for_update()
    data = db.execute(query).mappings().first()
    guard(data is not None, 404, "Trade record not found")
    return data

def create(db, table, **values):
    return db.execute(insert(table).values(**values).returning(table)).mappings().one()

def change(db, table, key, **values):
    return db.execute(update(table).where(table.c.id == key).values(**values).returning(table)).mappings().one()

def district_scope(actor, district):
    return actor.role in {"supervisor","value"} and actor.covers(district) or actor.can("moderate-market", district)

def organization_scope(actor, district):
    return actor.can("manage-accounts", district) or actor.can("manage-organizations", district)

def my_membership(db, actor, *, lock=False):
    q = select(members, organizations.c.status.label("organization_status")).join(
        organizations, members.c.organization_id == organizations.c.id
    ).where(members.c.user_id == actor.user_id, members.c.active.is_(True))
    current = None
    if lock:
        # Organization state and membership change are serialized under the same
        # organization row lock; re-read the relationship after acquiring it.
        current = db.execute(q).mappings().first()
        if current:
            row(db, organizations, current["organization_id"], lock=True)
    found = db.execute(q).mappings().first()
    guard(found and found["organization_status"] == "approved", 403, "Approved organization access required")
    if lock:
        guard(current and current["organization_id"]==found["organization_id"],409,"Organization membership changed; retry")
    return found

def _blocks_market(db, animal_id):
    from app.ilms.gps_blocks import blocks_sale
    return blocks_sale(db, animal_id)

def eligibility(db, animal):
    if not animal or animal.status != "active" or _blocks_market(db, animal.id):
        return Decimal(0)
    return Decimal(1 if animal.kind == "individual" else animal.unidentified_count)

def _owned_animal(db, listing, *, lock=False):
    owner = Actor(listing["owner_id"], "farmer", listing["district"])
    return animal_for_actor(db, owner, listing["animal_id"], write=True, lock=lock)

def _whole(quantity):
    return quantity == quantity.to_integral_value()

def _available(db, l):
    if l["status"] != "active":
        return ZERO
    active_owner = db.execute(select(User.id).where(User.id==l["owner_id"],User.status==AccountStatus.ACTIVE)).first()
    if not active_owner:
        return ZERO
    remaining = l["offered"] - l["completed"] - l["reserved"]
    if l["resource"] == "livestock":
        current = db.get(IlmsAnimal, l["animal_id"])
        remaining = min(remaining, eligibility(db, current)-l["reserved"])
    return max(ZERO, remaining)

def _public_listing(db, l):
    return {
        "id":l["id"], "owner_id":l["owner_id"], "title":l["title"], "resource":l["resource"],
        "category":l["category"], "unit":l["unit"], "district":l["district"], "location":l["location"],
        "condition":l["condition"], "description":l["description"], "photo_id":l["photo_id"], "asking_price":l["asking_price"],
        "offered":l["offered"], "reserved":l["reserved"], "completed":l["completed"], "available":_available(db,l),
        "status":l["status"], "created_at":l["created_at"], "updated_at":l["updated_at"],
        "catalogue_visible": l["catalogue_visible"],
    }

def _may_discover(actor, l):
    permitted = {"farmer":{"feed"}, "crop":{"manure"}, "partner":{"livestock"}}
    return l["resource"] in permitted.get(actor.role, set())

def _engagement_condition(actor):
    return or_(engagements.c.requester_id == actor.user_id, listings.c.owner_id == actor.user_id)

def _linked_participant(db, actor, listing_id):
    return db.execute(select(engagements.c.id).where(
        engagements.c.listing_id == listing_id, engagements.c.requester_id == actor.user_id
    ).limit(1)).first() is not None

def _can_view(db, actor, l):
    if l["owner_id"] == actor.user_id or district_scope(actor,l["district"]):
        return True
    if actor.role == "partner":
        my_membership(db, actor)
    return _linked_participant(db,actor,l["id"]) or _may_discover(actor,l) and _available(db,l) > 0

def _file_actor(db, actor):
    if isinstance(actor, Actor):
        return actor
    p = db.execute(select(Profile).join(User, User.id==Profile.user_id)
        .where(Profile.user_id==actor, User.status==AccountStatus.ACTIVE)).scalar_one_or_none()
    return Actor(actor,p.role,p.district) if p else None

def can_upload_listing_files(db, actor, listing_id):
    a = _file_actor(db,actor)
    return bool(a and db.execute(select(listings.c.id).where(
        listings.c.id==listing_id,listings.c.owner_id==a.user_id,
        listings.c.status.in_(["draft","active","paused"]))).first())

def can_view_listing_files(db, actor, listing_id, file_id=None):
    a = _file_actor(db,actor)
    l = db.execute(select(listings).where(listings.c.id==listing_id)).mappings().first()
    if not a or not l:
        return False
    if l["owner_id"]==a.user_id:
        return True
    if file_id is not None and l["photo_id"]!=file_id:
        return False
    try:
        return bool(_can_view(db,a,l))
    except HTTPException:
        return False

def _validate_photo(db, actor, listing_id, photo_id):
    if photo_id is None:
        return
    from app.ilms.comms.storage import validate_files
    validate_files(db,actor.user_id,"trade_listing",listing_id,[photo_id])

def _notify_trade(db, recipient, kind, title, body, reference, **extra):
    # Bound dispatch stays in the caller's transaction.
    from app.ilms.comms.notifications import notify
    notify(db, recipient, kind, title, body=body, resource_type="trade_engagement",
           resource_id=reference, **extra)

def trade_participants(db, actor, reference):
    """Resolve permitted participants without exposing private farm data."""
    e = row(db, engagements, reference)
    l = row(db, listings, e["listing_id"])
    guard(actor.user_id in {e["requester_id"],l["owner_id"]},404,"Trade conversation not found")
    if actor.role == "partner":
        my_membership(db,actor)
    return e["requester_id"], l["owner_id"]

@router.get("/listings")
def find_listings(q: str | None = Query(default=None, max_length=100), resource: Resource | None = None,
                  district: str | None = None, status: str | None = None, mine: bool = False,
                  category: str | None = Query(default=None,max_length=100), max_price: Money | None = None,
                  limit: int = Query(default=30,ge=1,le=100), offset: int = Query(default=0,ge=0,le=10000),
                  actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    if actor.role == "partner":
        my_membership(db, actor)
    query = select(listings)
    if mine:
        query = query.where(listings.c.owner_id == actor.user_id)
    elif actor.role in {"admin","value","supervisor"} or actor.can("moderate-market"):
        allowed = [area for area in DISTRICTS if district_scope(actor,area)]
        query = query.where(listings.c.district.in_(allowed))
    else:
        resource_role = {"crop":"manure","farmer":"feed","partner":"livestock"}.get(actor.role)
        guard(resource_role is not None,403,"Trade discovery is unavailable")
        query = query.where(listings.c.owner_id != actor.user_id, listings.c.resource == resource_role,
                            listings.c.status == "active", listings.c.offered > listings.c.reserved+listings.c.completed)
    for col, val in ((listings.c.resource,resource),(listings.c.district,district),(listings.c.status,status),(listings.c.category,category)):
        if val is not None:
            query = query.where(col == val)
    if q:
        needle = "%" + q.replace("\\","\\\\").replace("%","\\%").replace("_","\\_") + "%"
        query = query.where(or_(listings.c.title.ilike(needle,escape="\\"),listings.c.category.ilike(needle,escape="\\")))
    if max_price is not None:
        query = query.where(listings.c.asking_price <= max_price)
    entries = db.execute(query.order_by(listings.c.created_at.desc(),listings.c.id).offset(offset).limit(limit)).mappings()
    found = [_public_listing(db,l) for l in entries]
    if not mine and actor.role in {"farmer","crop","partner"}:
        found = [l for l in found if l["available"] > 0]
    return {"items":found, "limit":limit, "offset":offset}

@router.get("/listings/{listing_id}")
def get_listing(listing_id: UUID, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    l = row(db, listings, listing_id)
    guard(_can_view(db,actor,l),404,"Trade listing not found")
    return _public_listing(db,l)

@router.post("/listings", status_code=201)
def create_listing(body: NewListing, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor,"farmer","crop")
    guard(body.district in DISTRICTS and actor.covers(body.district),403,"Choose your approved district")
    guard(body.resource in ({"feed"} if actor.role=="crop" else {"feed","manure","livestock"}),403,"Listing type is not available to this role")
    guard((body.resource=="livestock") == (body.animal_id is not None),422,"Only livestock availability references an animal")
    if body.resource=="livestock":
        a = animal_for_actor(db,actor,body.animal_id,write=True,lock=True)
        guard(body.unit=="head" and _whole(body.quantity) and body.quantity<=eligibility(db,a),409,"Choose eligible livestock and a valid whole quantity")
    else:
        guard(body.unit!="head",422,"Choose an agricultural resource unit")
    guard(body.photo_id is None,422,"Create the draft listing before uploading its photo")
    values=body.model_dump(exclude={"quantity"})
    entry = create(db,listings,owner_id=actor.user_id,offered=body.quantity,**values)
    audit(db,actor,"trade.listing.create","trade_listing",entry["id"])
    out = _public_listing(db,entry)
    db.commit()
    return out

@router.patch("/listings/{listing_id}")
def edit_listing(listing_id: UUID, body: ListingEdit, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    original = row(db,listings,listing_id)
    guard(original["owner_id"]==actor.user_id,404,"Trade listing not found")
    a = _owned_animal(db,original,lock=True) if original["animal_id"] else None
    l = row(db,listings,listing_id,lock=True)
    guard(l["status"] not in {"closed","removed"},409,"Listing is closed")
    guard(body.quantity>=l["reserved"],409,"Quantity is below existing reservations")
    if a:
        guard(_whole(body.quantity) and body.quantity<=eligibility(db,a),409,"Offered livestock must be eligible")
    _validate_photo(db,actor,listing_id,body.photo_id)
    values = body.model_dump(exclude={"quantity"})
    if body.catalogue_visible is None:
        values.pop("catalogue_visible")
    entry = change(db,listings,listing_id,offered=l["completed"]+body.quantity,updated_at=now(), **values)
    audit(db,actor,"trade.listing.edit","trade_listing",listing_id)
    out = _public_listing(db,entry)
    db.commit()
    return out

@router.post("/listings/{listing_id}/status")
def listing_status(listing_id: UUID, body: ListingStatus, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    original = row(db,listings,listing_id)
    owner = original["owner_id"]==actor.user_id
    moderator = district_scope(actor,original["district"]) and body.status=="removed"
    guard((owner and body.status!="removed") or moderator,404,"Trade listing not found")
    a = _owned_animal(db,original,lock=True) if original["animal_id"] and owner else None
    l = row(db,listings,listing_id,lock=True)
    if l["status"] == body.status:
        return _public_listing(db,l)
    guard(l["status"] not in {"closed","removed"},409,"Listing is closed")
    if body.status=="active":
        guard(l["offered"]>l["completed"]+l["reserved"],409,"No unreserved quantity to publish")
        if a:
            guard(l["offered"]-l["completed"]<=eligibility(db,a),409,"Livestock are no longer eligible")
            other=db.execute(select(listings.c.id).where(listings.c.id!=listing_id,listings.c.animal_id==a.id,
                listings.c.status.in_(["active","paused"]))).first()
            guard(not other,409,"Livestock are already offered on another listing")
    if body.status=="closed":
        guard(l["reserved"]==0,409,"Cancel or complete accepted engagements first")
    if body.status=="removed":
        guard(body.reason is not None,422,"A moderation reason is required")
    terminal = body.status in {"closed","removed"}
    if terminal:
        cancelled = db.execute(update(engagements).where(engagements.c.listing_id==listing_id,
            engagements.c.status.in_(["requested","accepted"])).values(status="cancelled",updated_at=now())
            .returning(engagements.c.id,engagements.c.requester_id)).all()
        for reference, recipient in cancelled:
            _notify_trade(db,recipient,"trade_update","Exchange request cancelled","This listing is no longer available.",reference)
    newrow=change(db,listings,listing_id,status=body.status,updated_at=now(),reserved=ZERO if terminal else l["reserved"])
    audit(db,actor,"trade.listing."+body.status,"trade_listing",listing_id, context={"reason":body.reason} if body.reason else None)
    out=_public_listing(db,newrow)
    db.commit()
    return out

@router.post("/listings/{listing_id}/engagements",status_code=201)
def request_engagement(listing_id: UUID, body: EngagementBody, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    org = my_membership(db,actor,lock=True) if actor.role=="partner" else None
    l=row(db,listings,listing_id,lock=True)
    guard(l["owner_id"]!=actor.user_id and _may_discover(actor,l) and l["status"]=="active",404,"Trade listing not found")
    guard(body.quantity<=_available(db,l) and (l["resource"]!="livestock" or _whole(body.quantity)),409,"Requested quantity is unavailable")
    existing=db.execute(select(engagements).where(engagements.c.listing_id==listing_id,
        engagements.c.requester_id==actor.user_id,engagements.c.status.in_(["requested","accepted"]))).mappings().first()
    if existing:
        guard(existing["quantity"]==body.quantity and existing["message"]==body.message,409,"An active request already exists")
        return dict(existing)
    entry=create(db,engagements,listing_id=listing_id,requester_id=actor.user_id,quantity=body.quantity,
                 message=body.message,organization_id=org["organization_id"] if org else None)
    grant_conversation(db,"trade_engagement",entry["id"],[actor.user_id,l["owner_id"]],title=l["title"])
    audit(db,actor,"trade.engagement.request","trade_engagement",entry["id"])
    # Notification delivery is in-app; no external purchase or settlement.
    _notify_trade(db,l["owner_id"],"trade_request","New exchange request",l["title"],entry["id"])
    db.commit()
    return dict(entry)

@router.get("/engagements")
def list_engagements(listing_id: UUID | None = None, status: str | None = None, engagement_id: UUID | None = None,
                     limit: int = Query(default=30,ge=1,le=100), offset: int = Query(default=0,ge=0,le=10000),
                     actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    if actor.role=="partner":
        my_membership(db,actor)
    allowed=[a for a in DISTRICTS if district_scope(actor,a)]
    q = select(engagements,listings.c.title.label("listing_title")).join(listings).where(
        or_(_engagement_condition(actor),listings.c.district.in_(allowed)))
    if listing_id:
        q=q.where(engagements.c.listing_id==listing_id)
    if engagement_id:
        q=q.where(engagements.c.id==engagement_id)
    if status:
        q=q.where(engagements.c.status==status)
    return {"items":[dict(x) for x in db.execute(q.order_by(engagements.c.created_at.desc()).offset(offset).limit(limit)).mappings()]}

@router.post("/engagements/{engagement_id}/status")
def engagement_status(engagement_id: UUID, body: EngagementStatus, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    if actor.role=="partner":
        my_membership(db,actor,lock=True)
    e0=row(db,engagements,engagement_id)
    l0=row(db,listings,e0["listing_id"])
    is_owner=l0["owner_id"]==actor.user_id
    is_requester=e0["requester_id"]==actor.user_id
    guard(is_owner or is_requester,404,"Trade engagement not found")
    guard(body.status=="cancelled" or is_owner,403,"Only the listing owner can change this status")
    if e0["organization_id"] and body.status=="accepted":
        o=row(db,organizations,e0["organization_id"],lock=True)
        membership=db.execute(select(members.c.id).where(members.c.organization_id==o["id"],
            members.c.user_id==e0["requester_id"],members.c.active.is_(True))).first()
        guard(o["status"]=="approved" and membership,409,"Partner participation is inactive")
    a = _owned_animal(db,l0,lock=True) if l0["animal_id"] and body.status in {"accepted","completed"} else None
    l=row(db,listings,e0["listing_id"],lock=True)
    e=row(db,engagements,engagement_id,lock=True)
    if e["status"]==body.status:
        if body.status=="completed":
            guard((body.quantity is None or e["completed_quantity"]==body.quantity) and
                  (body.amount is None or e["amount"]==body.amount) and (body.paid is None or e["paid"]==body.paid),
                  409,"This exchange already has a different confirmed outcome")
        return dict(e)
    current=e["status"]
    allowed={"requested":{"accepted","declined","cancelled"},"accepted":{"cancelled","completed"}}
    guard(body.status in allowed.get(current,set()),409,"Invalid trade engagement transition")
    values={"status":body.status,"updated_at":now()}
    if body.terms is not None:
        values["terms"]=body.terms
    reserved=l["reserved"]
    completed=l["completed"]
    if body.status=="accepted":
        guard(body.quantity is None and body.amount is None and body.paid is None,422,"Complete the exchange before recording an outcome")
        guard(e["quantity"]<=_available(db,l),409,"Not enough available quantity to reserve")
        reserved+=e["quantity"]
    if current=="accepted" and body.status in {"cancelled","completed"}:
        reserved-=e["quantity"]
    if body.status=="completed":
        qty=body.quantity or e["quantity"]
        guard(qty<=e["quantity"],409,"Completion cannot exceed the accepted reservation")
        guard(body.paid is None or body.amount is not None and body.paid<=body.amount,422,"Received amount exceeds the agreed total")
        if a:
            guard(_whole(qty) and qty<=eligibility(db,a),409,"Livestock are no longer eligible")
            record=complete_sale(db,actor,a.id,int(qty),body.amount,body.paid,
                                 note="Institutional market engagement "+str(engagement_id),reconcile_market=False)
            values["record_id"]=record.id
        completed+=qty
        values.update(completed_quantity=qty,amount=body.amount,paid=body.paid)
    elif body.quantity is not None or body.amount is not None or body.paid is not None:
        raise HTTPException(422,"Completion fields are valid only when recording the outcome")
    change(db,listings,l["id"],reserved=reserved,completed=completed,updated_at=now())
    entry=change(db,engagements,engagement_id,**values)
    if a is not None and body.status=="completed":
        reconcile_animal_listings(db,a.id,int(eligibility(db,a)))
    audit(db,actor,"trade.engagement."+body.status,"trade_engagement",engagement_id)
    other=e["requester_id"] if is_owner else l["owner_id"]
    _notify_trade(db,other,"trade_update","Exchange request updated",body.status,engagement_id)
    db.commit()
    return dict(entry)

def reconcile_animal_listings(db, animal_id: UUID, eligible_quantity: int):
    """Caller holds farm and animal locks, then acquires listing locks."""
    remaining=max(0,eligible_quantity)
    rows=db.execute(select(listings).where(listings.c.animal_id==animal_id,
        listings.c.status.in_(["active","paused"])).order_by(listings.c.id).with_for_update()).mappings().all()
    for listing in rows:
        capacity=Decimal(remaining)
        reserved=ZERO
        active=db.execute(select(engagements).where(engagements.c.listing_id==listing["id"],
             engagements.c.status=="accepted").order_by(engagements.c.created_at,engagements.c.id).with_for_update()).mappings().all()
        for request in active:
            if reserved+request["quantity"]>capacity:
                change(db,engagements,request["id"],status="cancelled",updated_at=now())
                _notify_trade(db,request["requester_id"],"trade_update","Reservation released",
                              "Livestock are no longer available in the agreed quantity.",request["id"])
            else:
                reserved+=request["quantity"]
        offered=min(listing["offered"],listing["completed"]+capacity)
        new_status=listing["status"] if capacity>0 else "paused"
        if offered<=0:
            offered=listing["offered"]
        change(db,listings,listing["id"],reserved=reserved,offered=offered,status=new_status,updated_at=now())
        remaining-=min(remaining,int(offered-listing["completed"]))

class RecordEngagement(Input):
    farm_id: UUID
    feed_name: Short | None = None

@router.post("/engagements/{engagement_id}/record")
def record_exchange(engagement_id: UUID, body: RecordEngagement,
                    actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    from app.ilms.records_access import farm_for_actor
    from app.ilms.records_models import IlmsFarmRecord, IlmsFeedStock
    from app.ilms.records_service import money
    require(actor,"farmer")
    farm=farm_for_actor(db,actor,body.farm_id,write=True,lock=True)
    first=row(db,engagements,engagement_id)
    l=row(db,listings,first["listing_id"],lock=True)
    e=row(db,engagements,engagement_id,lock=True)
    feed=l["resource"]=="feed" and e["requester_id"]==actor.user_id
    manure=l["resource"]=="manure" and l["owner_id"]==actor.user_id
    guard(feed or manure,404,"Eligible completed exchange not found")
    guard(e["status"]=="completed",409,"Complete the exchange before recording it")
    if e["record_id"]:
        item=db.get(IlmsFarmRecord,e["record_id"])
        guard(item is not None and item.farm_id==farm.id,409,"This outcome was already recorded on a different farm")
        return {"record_id":e["record_id"]}
    stock=None
    if feed:
        name=(body.feed_name or l["category"]).strip()[:120]
        normalized=name.casefold()[:120]
        stock=db.scalar(select(IlmsFeedStock).where(IlmsFeedStock.farm_id==farm.id,
            IlmsFeedStock.name_normalized==normalized,IlmsFeedStock.unit==l["unit"]).with_for_update())
        if stock is None:
            stock=IlmsFeedStock(farm_id=farm.id,name=name,name_normalized=normalized,unit=l["unit"],balance=ZERO,reorder_level=ZERO)
            db.add(stock)
            db.flush()
        stock.balance+=e["completed_quantity"]
    record=IlmsFarmRecord(farm_id=farm.id,actor_id=actor.user_id,activity="feed_purchase" if feed else "income",
        stock_id=stock.id if stock else None,effective_on=now().date(),quantity=e["completed_quantity"],unit=l["unit"],
        note="Completed agricultural exchange: "+l["title"],attributes={"trade_engagement_id":str(engagement_id)})
    db.add(record)
    db.flush()
    if e["amount"] is not None and e["amount"]>0:
        money(db,actor,record,"expense" if feed else "income",e["amount"],e["paid"] or ZERO)
    change(db,engagements,engagement_id,record_id=record.id,updated_at=now())
    audit(db,actor,"trade.engagement.record","trade_engagement",engagement_id)
    db.commit()
    return {"record_id":record.id}

@router.get("/organizations")
def list_organizations(actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    if actor.role=="partner":
        membership=my_membership(db,actor)
        org=row(db,organizations,membership["organization_id"])
        return {"items":[{"id":org["id"],"name":org["name"],"district":org["district"],"status":org["status"]}]}
    districts=[d for d in DISTRICTS if organization_scope(actor,d)]
    guard(districts,403,"Organization administration is unavailable")
    records=db.execute(select(organizations).where(organizations.c.district.in_(districts))
        .order_by(organizations.c.name).limit(500)).mappings().all()
    roster=db.execute(select(members,User.full_name).join(User,User.id==members.c.user_id).where(
        members.c.organization_id.in_([o["id"] for o in records]))).mappings().all()
    return {"items":[{**o,"representatives":[dict(m) for m in roster if m["organization_id"]==o["id"]]} for o in records]}

@router.post("/organizations",status_code=201)
def new_organization(body: OrganizationBody, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    guard(body.district in DISTRICTS and organization_scope(actor,body.district),403,"Organization jurisdiction is unavailable")
    from sqlalchemy.exc import IntegrityError
    try:
        item=create(db,organizations,name=body.name,name_key=body.name.casefold(),district=body.district,created_by=actor.user_id)
        audit(db,actor,"trade.organization.create","trade_organization",item["id"])
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409,"An organization with this name already exists in this district") from None
    return dict(item)

@router.patch("/organizations/{organization_id}")
def edit_organization(organization_id: UUID, body: OrganizationBody,
                      actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    o=row(db,organizations,organization_id,lock=True)
    guard(organization_scope(actor,o["district"]),404,"Trade organization not found")
    guard(body.district in DISTRICTS and organization_scope(actor,body.district),403,"Organization jurisdiction is unavailable")
    registered=db.execute(select(members.c.id).where(members.c.organization_id==organization_id,members.c.active.is_(True))).first()
    guard(body.district==o["district"] or not registered,409,"Suspend active representatives before changing jurisdiction")
    from sqlalchemy.exc import IntegrityError
    try:
        item=change(db,organizations,organization_id,name=body.name,name_key=body.name.casefold(),district=body.district,updated_at=now())
        audit(db,actor,"trade.organization.edit","trade_organization",organization_id)
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409,"An organization with this name already exists in this district") from None
    return dict(item)

@router.post("/organizations/{organization_id}/status")
def organization_status(organization_id: UUID, body: OrgStatus,
                        actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    o=row(db,organizations,organization_id,lock=True)
    guard(organization_scope(actor,o["district"]),404,"Trade organization not found")
    if o["status"]==body.status:
        return dict(o)
    entry=change(db,organizations,organization_id,status=body.status,decision_reason=body.reason,
        reviewed_by=actor.user_id,updated_at=now())
    audit(db,actor,"trade.organization."+body.status,"trade_organization",organization_id)
    db.commit()
    return dict(entry)

@router.post("/organizations/{organization_id}/representatives")
def representative_status(organization_id: UUID, body: Representative,
                          actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    o=row(db,organizations,organization_id,lock=True)
    guard(organization_scope(actor,o["district"]),404,"Trade organization not found")
    target=db.execute(select(Profile,User).join(User,User.id==Profile.user_id)
        .where(Profile.user_id==body.user_id).with_for_update(of=User)).first()
    guard(target is not None and target[0].role=="partner" and organization_scope(actor,target[0].district),
          404,"Eligible organization representative not found")
    prior=db.execute(select(members).where(members.c.organization_id==organization_id,members.c.user_id==body.user_id)).mappings().first()
    if body.active:
        guard(o["status"]=="approved" and target[1].status==AccountStatus.ACTIVE,409,"Organization and account must already be approved")
        other=db.execute(select(members.c.id).where(members.c.organization_id!=organization_id,
            members.c.user_id==body.user_id,members.c.active.is_(True))).first()
        guard(not other,409,"Suspend this person's existing organization access first")
    else:
        guard(prior,404,"Trade membership not found")
    if prior and prior["active"]==body.active:
        return dict(prior)
    entry=(change(db,members,prior["id"],active=body.active,updated_at=now()) if prior
           else create(db,members,organization_id=organization_id,user_id=body.user_id,active=True))
    audit(db,actor,"trade.organization.representative","trade_organization",organization_id,
        context={"user_id":str(body.user_id),"active":body.active})
    db.commit()
    return dict(entry)

def _complaint_scope(actor,c):
    return actor.user_id==c["reporter_id"] or (c["reply_requested"] and actor.user_id==c["respondent_id"]) or district_scope(actor,c["district"])

@router.get("/complaints")
def find_complaints(status: str | None = None, limit: int = Query(default=30,ge=1,le=100),offset: int=Query(default=0,ge=0,le=10000),
                    actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    allowed=[a for a in DISTRICTS if district_scope(actor,a)]
    q=select(complaints,listings.c.title.label("listing_title")).join(listings).where(or_(
        complaints.c.reporter_id==actor.user_id,
        and_(complaints.c.respondent_id==actor.user_id,complaints.c.reply_requested.is_(True)),
        complaints.c.district.in_(allowed)))
    if status:
        q=q.where(complaints.c.status==status)
    return {"items":[dict(c) for c in db.execute(q.order_by(complaints.c.created_at.desc()).offset(offset).limit(limit)).mappings()]}

@router.get("/complaints/{complaint_id}")
def complaint_detail(complaint_id: UUID, actor: Actor = Depends(get_actor),db: Session=Depends(get_db)):
    c=row(db,complaints,complaint_id)
    guard(_complaint_scope(actor,c),404,"Exchange complaint not found")
    history=db.execute(select(complaint_updates).where(complaint_updates.c.complaint_id==complaint_id)
        .order_by(complaint_updates.c.created_at)).mappings()
    return {**c,"updates":[dict(u) for u in history]}

@router.post("/complaints",status_code=201)
def new_complaint(body: ComplaintBody, actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    require(actor,"farmer","crop","partner")
    if actor.role=="partner":
        my_membership(db,actor,lock=True)
    l=row(db,listings,body.listing_id,lock=True)
    respondent=l["owner_id"]
    if body.engagement_id:
        e=row(db,engagements,body.engagement_id)
        guard(e["listing_id"]==l["id"] and actor.user_id in {e["requester_id"],l["owner_id"]},404,"Trade engagement not found")
        if actor.user_id==respondent:
            respondent=e["requester_id"]
    else:
        guard(actor.user_id!=respondent and _can_view(db,actor,l),404,"Trade listing not found")
    prior=db.execute(select(complaints.c.id).where(complaints.c.listing_id==l["id"],
        complaints.c.engagement_id==body.engagement_id,complaints.c.reporter_id==actor.user_id,
        complaints.c.status.in_(["submitted","in_review"]))).first()
    guard(not prior,409,"An open report already exists for this exchange")
    c=create(db,complaints,listing_id=l["id"],engagement_id=body.engagement_id,reporter_id=actor.user_id,
        respondent_id=respondent,district=l["district"],category=body.category,detail=body.detail)
    audit(db,actor,"trade.complaint.create","trade_complaint",c["id"])
    db.commit()
    return dict(c)

@router.post("/complaints/{complaint_id}/updates")
def update_complaint(complaint_id: UUID, body: ComplaintUpdate,
                     actor: Actor = Depends(get_actor), db: Session = Depends(get_db)):
    from app.ilms.comms.notifications import notify
    c=row(db,complaints,complaint_id,lock=True)
    guard(_complaint_scope(actor,c),404,"Exchange complaint not found")
    guard(c["status"] in {"submitted","in_review"},409,"Complaint is closed")
    values={"updated_at":now()}
    if body.action=="reply":
        guard(actor.user_id==c["reporter_id"] or actor.user_id==c["respondent_id"] and c["reply_requested"],
              403,"Only a participant can provide this response")
    else:
        guard(district_scope(actor,c["district"]),403,"Complaint is outside your assigned jurisdiction")
        values["status"]={"review":"in_review","request_reply":"in_review","resolve":"resolved","dismiss":"dismissed"}[body.action]
        if body.action=="request_reply":
            values["reply_requested"]=True
            notify(db,c["respondent_id"],"trade_complaint","A complaint response was requested",
                   resource_type="trade_complaint",resource_id=complaint_id)
        notify(db,c["reporter_id"],"trade_complaint","Your exchange complaint was updated",
               resource_type="trade_complaint",resource_id=complaint_id)
    event=create(db,complaint_updates,complaint_id=complaint_id,actor_id=actor.user_id,action=body.action,note=body.note)
    item=change(db,complaints,complaint_id,**values)
    audit(db,actor,"trade.complaint."+body.action,"trade_complaint",complaint_id)
    db.commit()
    return {**item,"update":dict(event)}
