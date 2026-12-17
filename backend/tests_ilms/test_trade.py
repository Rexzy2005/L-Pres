"""PostgreSQL workflows; run only with the isolated GitHub Actions fixtures."""
from concurrent.futures import ThreadPoolExecutor
from decimal import Decimal
from threading import Barrier
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.database.session import SessionLocal
from app.ilms.access import Actor, utcnow
from app.ilms.identity_models import Profile
from app.ilms.trade import (
    ComplaintBody, ComplaintUpdate, EngagementBody, EngagementStatus, ListingStatus,
    NewListing, OrganizationBody, OrgStatus, Representative, complaint_detail, create_listing,
    engagement_status, get_listing, listing_status, new_complaint, new_organization,
    organization_status, representative_status, request_engagement, update_complaint,
)
from app.ilms.trade_models import listings
from app.models.user import User

D = Decimal

def account(db, role, area="Bassa"):
    uid=uuid4()
    u=User(id=uid,full_name="Test "+role,phone="+2348"+str(uid.int % 10**9).zfill(9),hashed_password="fixture")
    db.add(u)
    db.flush()
    db.add(Profile(user_id=uid,role=role,district=area,privacy_accepted_at=utcnow(),onboarding_complete=True))
    db.commit()
    return Actor(uid,role,area)

def feed(db,crop):
    l=create_listing(NewListing(title="Groundnut haulms",resource="feed",category="Groundnut haulms",
        unit="kg",district=crop.district,location="General Bassa area",condition="Dry, stored under cover",
        quantity=D(100)),crop,db)
    return listing_status(l["id"],ListingStatus(status="active"),crop,db)["id"]

def test_participants_resolve_complaint_without_cross_scope_leak(db_session):
    db=db_session
    crop=account(db,"crop")
    farmer=account(db,"farmer")
    outsider=account(db,"supervisor","Jos South")
    reviewer=account(db,"value")
    listing=feed(db,crop)
    e=request_engagement(listing,EngagementBody(quantity=D(50)),farmer,db)
    r=new_complaint(ComplaintBody(listing_id=listing,engagement_id=e["id"],category="exchange_disagreement",
        detail="Confirm pickup details"),farmer,db)
    with pytest.raises(HTTPException) as blocked:
        complaint_detail(r["id"],outsider,db)
    assert blocked.value.status_code==404
    update_complaint(r["id"],ComplaintUpdate(action="request_reply",note="Please confirm the handoff."),reviewer,db)
    update_complaint(r["id"],ComplaintUpdate(action="reply",note="Pickup clarified."),crop,db)
    update_complaint(r["id"],ComplaintUpdate(action="resolve",note="Participants agreed."),reviewer,db)
    assert complaint_detail(r["id"],farmer,db)["status"]=="resolved"

def test_concurrent_acceptance_cannot_over_reserve_then_completion_is_single_effect(db_session):
    db=db_session
    crop=account(db,"crop")
    first=account(db,"farmer")
    second=account(db,"farmer")
    listing=feed(db,crop)
    keys=[request_engagement(listing,EngagementBody(quantity=D(70)),a,db)["id"] for a in (first,second)]
    sync=Barrier(2)
    def accept(eid):
        with SessionLocal() as session:
            sync.wait(timeout=10)
            try:
                engagement_status(eid,EngagementStatus(status="accepted"),crop,session)
                return eid
            except HTTPException as exc:
                assert exc.status_code==409
                return None
    with ThreadPoolExecutor(max_workers=2) as pool:
        result=list(pool.map(accept,keys))
    winner=next(x for x in result if x)
    assert result.count(None)==1
    accepted=db.execute(select(listings).where(listings.c.id==listing)).mappings().one()
    assert accepted["reserved"]==D(70)
    engagement_status(winner,EngagementStatus(status="completed",quantity=D(60)),crop,db)
    engagement_status(winner,EngagementStatus(status="completed",quantity=D(60)),crop,db)
    final=db.execute(select(listings).where(listings.c.id==listing)).mappings().one()
    assert (final["reserved"],final["completed"])==(D(0),D(60))

def test_org_lifecycle_suspends_market_relationship_not_individual_profile(db_session):
    from app.ilms.trade import my_membership
    db=db_session
    admin=account(db,"admin")
    partner=account(db,"partner")
    org=new_organization(OrganizationBody(name="Commodity Co-op",district="Bassa"),admin,db)
    with pytest.raises(HTTPException):
        representative_status(org["id"],Representative(user_id=partner.user_id,active=True),admin,db)
    db.rollback()
    organization_status(org["id"],OrgStatus(status="approved",reason="Review complete"),admin,db)
    representative_status(org["id"],Representative(user_id=partner.user_id,active=True),admin,db)
    assert my_membership(db,partner)["organization_id"]==org["id"]
    organization_status(org["id"],OrgStatus(status="suspended",reason="Periodic review"),admin,db)
    with pytest.raises(HTTPException) as denied:
        my_membership(db,partner)
    assert denied.value.status_code==403
    assert db.get(Profile,partner.user_id).role=="partner"


def test_partner_sees_only_published_market_stock_and_partial_sale_posts_once(db_session):
    from app.ilms.records_models import IlmsAnimal, IlmsFarm, IlmsFinancialEntry, IlmsSpecies
    db=db_session
    farmer=account(db,"farmer")
    partner=account(db,"partner")
    admin=account(db,"admin")
    crop=account(db,"crop")
    if db.get(IlmsSpecies,"cattle") is None:
        db.add(IlmsSpecies(code="cattle", label="Cattle", production_units={}))
        db.flush()
    farm=IlmsFarm(owner_id=farmer.user_id,name="Review farm",district="Bassa",community="Bassa",farm_type="livestock")
    db.add(farm)
    db.flush()
    animal=IlmsAnimal(farm_id=farm.id,species="cattle",name="Cattle group",kind="group",unidentified_count=5)
    db.add(animal)
    db.commit()
    org=new_organization(OrganizationBody(name="Authorized Cattle Co-op",district="Bassa"),admin,db)
    organization_status(org["id"],OrgStatus(status="approved",reason="Approval recorded"),admin,db)
    representative_status(org["id"],Representative(user_id=partner.user_id,active=True),admin,db)
    listing=create_listing(NewListing(title="Available cattle",resource="livestock",category="Cattle",unit="head",
        district="Bassa",location="General Bassa area",condition="Condition available on request",
        quantity=D(3),animal_id=animal.id),farmer,db)
    with pytest.raises(HTTPException) as draft:
        get_listing(listing["id"],partner,db)
    assert draft.value.status_code==404
    listing_status(listing["id"],ListingStatus(status="active"),farmer,db)
    public=get_listing(listing["id"],partner,db)
    assert public["available"]==D(3)
    assert not {"animal_id","farm_id","latitude","financial_records"} & public.keys()
    with pytest.raises(HTTPException) as blocked:
        request_engagement(listing["id"],EngagementBody(quantity=D(1)),crop,db)
    assert blocked.value.status_code==404
    db.rollback()
    request=request_engagement(listing["id"],EngagementBody(quantity=D(2)),partner,db)
    engagement_status(request["id"],EngagementStatus(status="accepted"),farmer,db)
    assert db.get(IlmsAnimal,animal.id).unidentified_count==5
    result=engagement_status(request["id"],EngagementStatus(status="completed",quantity=D(1),amount=D(100),paid=D(30)),farmer,db)
    duplicate=engagement_status(request["id"],EngagementStatus(status="completed",quantity=D(1),amount=D(100),paid=D(30)),farmer,db)
    assert result["record_id"]==duplicate["record_id"]
    assert db.get(IlmsAnimal,animal.id).unidentified_count==4
    assert get_listing(listing["id"],partner,db)["available"]==D(2)
    financial=db.execute(select(IlmsFinancialEntry).where(IlmsFinancialEntry.record_id==result["record_id"])).scalar_one()
    assert (financial.amount,financial.settled)==(D(100),D(30))


def test_engagement_link_lookup_does_not_widen_relationship_scope(db_session):
    from app.ilms.trade import list_engagements

    db = db_session
    owner = account(db, "crop")
    requester = account(db, "farmer")
    unrelated = account(db, "farmer")
    outside_officer = account(db, "supervisor", "Jos South")
    listing_id = feed(db, owner)
    other_listing_id = feed(db, owner)
    target = request_engagement(listing_id, EngagementBody(quantity=D(2)), requester, db)
    request_engagement(other_listing_id, EngagementBody(quantity=D(1)), requester, db)

    def lookup(actor):
        return list_engagements(engagement_id=target["id"], limit=30, offset=0, actor=actor, db=db)["items"]

    assert [item["id"] for item in lookup(owner)] == [target["id"]]
    assert [item["id"] for item in lookup(requester)] == [target["id"]]
    assert lookup(unrelated) == []
    assert lookup(outside_officer) == []
