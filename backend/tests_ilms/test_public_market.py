"""Anonymous catalogue data minimization and seller opt-in."""
from decimal import Decimal
from uuid import uuid4

from sqlalchemy import update

from app.ilms.access import Actor, utcnow
from app.ilms.identity_models import Profile
from app.ilms.records_models import IlmsAnimal, IlmsFarm
from app.ilms.trade import ListingEdit, edit_listing
from app.ilms.trade_models import listings
from app.models.user import User
from app.shared.enums import AccountStatus


def account(db, role):
    uid = uuid4()
    db.add(User(id=uid, full_name="Catalogue fixture", phone="+2348" + str(uid.int % 10**9).zfill(9),
                hashed_password="fixture"))
    db.flush()
    db.add(Profile(user_id=uid, role=role, district="Bassa", privacy_accepted_at=utcnow(),
                   onboarding_complete=True))
    db.commit()
    return Actor(uid, role, "Bassa")


def listing(db, owner, *, title="Groundnut bales", status="active", public=True, resource="feed", animal=None):
    key = uuid4()
    db.execute(listings.insert().values(
        id=key, title=title, owner_id=owner.user_id, resource=resource, category="Internal classification",
        unit="head" if animal else "bales", district="Bassa", location="Restricted farm address",
        condition="Private handling details", description="Private seller notes", status=status,
        asking_price=Decimal("2300"), offered=Decimal("3"), photo_id=uuid4(), animal_id=animal,
        catalogue_visible=public,
    ))
    db.commit()
    return key


def test_public_catalogue_is_opt_in_minimal_and_cannot_submit_request(client, db_session):
    db = db_session
    owner = account(db, "crop")
    suspended = account(db, "crop")
    available = listing(db, owner)
    no_consent = listing(db, owner, title="Private active inventory", public=False)
    paused = listing(db, owner, title="Paused harvest", status="paused")
    draft = listing(db, owner, title="Draft harvest", status="draft")
    exhausted = listing(db, owner, title="Exhausted supply")
    blocked = listing(db, suspended, title="Suspended account inventory")
    masked = listing(db, owner, title="Groundnut bales call +234 801 234 5678 or buyer@example.com")
    db.execute(update(listings).where(listings.c.id == exhausted).values(reserved=3))
    db.execute(update(User).where(User.id == suspended.user_id).values(status=AccountStatus.SUSPENDED))
    db.commit()

    path = "/api/v1/ilms/public/marketplace"
    response = client.get(path, params={"resource": "feed"})
    assert response.status_code == 200
    assert "no-store" in {directive.strip() for directive in response.headers["cache-control"].split(",")}
    items = {row["id"]: row for row in response.json()["items"]}
    assert set(items) == {str(available), str(masked)}
    assert set(items[str(available)]) == {"id", "title", "resource", "unit", "available", "asking_price"}
    assert items[str(masked)]["title"] == "Animal feed"
    assert not any(x in response.text for x in ("Restricted farm", "Private seller", "buyer@example.com", str(owner.user_id)))
    assert client.get(path, params={"limit": 1}).json()["has_more"] is True
    assert client.get(path + "/" + str(available)).json() == items[str(available)]
    for private in (no_consent, paused, draft, exhausted, blocked):
        assert client.get(path + "/" + str(private)).status_code == 404
    assert client.get("/api/v1/ilms/trade/listings/" + str(available)).status_code == 401
    assert client.post("/api/v1/ilms/trade/listings/" + str(available) + "/engagements", json={"quantity": 1}).status_code == 401

    kwargs = dict(title="Groundnut bales", category="Groundnut", location="Bassa",
                  condition="Dry", quantity=Decimal("3"), asking_price=Decimal("2300"))
    edit_listing(available, ListingEdit(**kwargs), owner, db)
    assert client.get(path + "/" + str(available)).status_code == 200
    edit_listing(available, ListingEdit(**kwargs, catalogue_visible=False), owner, db)
    assert client.get(path + "/" + str(available)).status_code == 404


def test_public_livestock_requires_available_eligible_inventory(client, db_session):
    db = db_session
    farmer = account(db, "farmer")
    farm = IlmsFarm(owner_id=farmer.user_id, name="Private farm", district="Bassa", community="Bassa", farm_type="livestock")
    db.add(farm)
    db.flush()
    available = IlmsAnimal(farm_id=farm.id, species="cattle", name="Private name", kind="group", unidentified_count=2)
    unavailable = IlmsAnimal(farm_id=farm.id, species="cattle", name="Other herd", kind="group", unidentified_count=0)
    db.add_all([available, unavailable])
    db.commit()
    public = listing(db, farmer, title="Cattle group", resource="livestock", animal=available.id)
    listing(db, farmer, title="Unavailable group", resource="livestock", animal=unavailable.id)
    response = client.get("/api/v1/ilms/public/marketplace", params={"resource": "livestock"})
    assert response.status_code == 200
    assert [row["id"] for row in response.json()["items"]] == [str(public)]
    assert Decimal(response.json()["items"][0]["available"]) == 2
    assert "Private farm" not in response.text and str(available.id) not in response.text
