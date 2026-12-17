"""Seed fictional records into the expressly isolated L-PRES pitch database."""
import argparse
import hashlib
import hmac
import os
from datetime import timedelta
from uuid import UUID, uuid5

from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import func, select, text, update
from sqlalchemy.engine import make_url

from app.core.config import is_neon_host, settings
from app.core.security import get_password_hash
from app.database.session import SessionLocal
from app.ilms import records_service as records
from app.ilms.access import ROLES, ROLE_PERMISSIONS, audit, utcnow, Actor
from app.ilms.comms.messaging import grant_conversation, send_message
from app.ilms.gps_models import SecurityIncident, TrackingGrant
from app.ilms.health.models import (ExtensionActivity, ExtensionAssignment, HealthCase, IllnessReport, SupportRequest)
from app.ilms.identity import DEFAULT_PREFERENCES
from app.ilms.identity_models import AuditEvent, AuthSession, Profile, ScopeGrant
from app.ilms.records_contracts import AnimalCreate, FarmCreate, FeedStockCreate, RecordCreate
from app.ilms.records_models import IlmsFarm, IlmsFarmAssignment, IlmsFarmRecord
from app.ilms.schema import alembic_config, schema_ready
from app.ilms.trade_models import complaints, engagements, listings, members, organizations
from app.models.user import User
from app.shared.enums import AccountStatus, UserRole

DISTRICT = "Jos South"
NAMESPACE = UUID("f1813a49-ed2f-4b3f-80a4-947d61897aac")
MARKER = "pitch.seed.v1"
# Phone-shaped login identifiers only: never contact them. Outbound services must be off.
PEOPLE = {
    "farmer": ("07000009901", "Dogo James", "Kuru", "Kuru Ridge Livestock Farm"),
    "crop": ("07000009902", "Martha Danladi", "Gyel", "Gyel Field Growers"),
    "partner": ("07000009903", "Habila Gyang", "Bukuru", "Plateau Harvest Cooperative"),
    "extension": ("07000009904", "Emily Bot", "Kuru", "Pitch Agricultural Extension"),
    "health": ("07000009905", "John Chung", "Kuru", "Pitch Animal Health Desk"),
    "supervisor": ("07000009906", "Abigail Dung", "Bukuru", "Pitch District Supervision"),
    "value": ("07000009907", "Samuel Davou", "Gyel", "Pitch Value Chain Desk"),
    "coordinator": ("07000009908", "Lydia Pam", "Kuru", "Pitch Extension Coordination"),
    "security": ("07000009909", "Mark Gyang", "Bukuru", "Pitch Livestock Security Desk"),
}
BROWSER_ROLES = {"farmer": "livestock-farmer", "crop": "crop-farmer",
                 "partner": "market-partner", "extension": "extension-worker"}


def uid(key):
    return uuid5(NAMESPACE, key)


def user_id(role):
    return uid("user/" + role)


def password_for(role, key):
    return hmac.new(key.encode(), ("lpres-pitch/v1/" + role).encode(), hashlib.sha256).hexdigest()[:32]


def guard_target(production):
    url = make_url(settings.DATABASE_URL.get_secret_value())
    host = os.environ.get("ILMS_PITCH_DATABASE_HOST", "")
    name = "neondb" if production else "lpres_pitch"
    if url.host != host or url.database != name or not url.username or not url.password:
        raise SystemExit("Pitch setup requires the exact approved host and database.")
    if production and (os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("GITHUB_REF") != "refs/heads/main"):
        raise SystemExit("Production pitch setup requires the protected main GitHub Actions job.")
    is_ci = not production and host == "127.0.0.1" and settings.ENVIRONMENT == "test" and os.environ.get("GITHUB_ACTIONS") == "true"
    is_direct_neon = is_neon_host(host) and host.startswith("ep-") and not host.split(".", 1)[0].endswith("-pooler")
    if not is_ci and not (is_direct_neon and url.query.get("sslmode") in {"require", "verify-ca", "verify-full"}):
        raise SystemExit("Pitch setup requires direct TLS Neon or the isolated GitHub PostgreSQL service.")
    if settings.DATABASE_MIGRATION_URL is not None:
        direct = make_url(settings.DATABASE_MIGRATION_URL.get_secret_value())
        if direct != url:
            raise SystemExit("Alembic URL must match the approved pitch database connection.")
    if os.environ.get("ILMS_RESET_SMS_URL") or os.environ.get("ILMS_RESET_SMS_TOKEN"):
        raise SystemExit("Outbound SMS must be disabled for fictional pitch accounts.")


def seed(db, key, production):
    if set(PEOPLE) != ROLES - {"admin"}:
        raise RuntimeError("Update pitch accounts to match the current roles.")
    db.execute(text("SELECT pg_advisory_xact_lock(1073019045)"))
    phones = [person[0] for person in PEOPLE.values()]
    ids = [user_id(role) for role in PEOPLE]
    if production:
        # Staff demo permissions are truly operational role permissions. Refuse a
        # mixed-data rollout, including markets discoverable across districts.
        admins = select(Profile.user_id).join(User, User.id == Profile.user_id).where(
            Profile.role == "admin", User.status == AccountStatus.ACTIVE)
        covered_admin = admins.where((Profile.district == DISTRICT) | Profile.user_id.in_(
            select(ScopeGrant.user_id).where(ScopeGrant.permission == "global-scope",
                                           ScopeGrant.district == "*", ScopeGrant.revoked_at.is_(None))))
        if not db.scalar(covered_admin.limit(1)):
            print("No existing authorized ILMS administrator covers Jos South; oversight is not yet available.")
        if db.scalar(select(User.id).where(User.id.not_in(ids), User.id.not_in(admins),
                                           User.role != UserRole.ADMIN).limit(1)):
            raise RuntimeError("Operational accounts exist. An isolated pitch environment is required.")
        if db.scalar(select(Profile.user_id).where(Profile.user_id.not_in(ids), Profile.role != "admin").limit(1)):
            raise RuntimeError("Operational ILMS profiles exist. An isolated pitch environment is required.")
        if db.scalar(select(IlmsFarm.id).where(IlmsFarm.owner_id.not_in(ids)).limit(1)):
            raise RuntimeError("Operational farm records exist. An isolated pitch environment is required.")
        if db.scalar(select(listings.c.id).where(listings.c.owner_id.not_in(ids)).limit(1)):
            raise RuntimeError("Operational exchange listings exist. An isolated pitch environment is required.")
    if db.scalar(select(AuditEvent.id).where(AuditEvent.action == MARKER, AuditEvent.actor_id == user_id("farmer"))):
        return False
    if db.scalar(select(User.id).where((User.phone.in_(phones)) | (User.id.in_(ids))).limit(1)):
        raise RuntimeError("A pitch phone or reserved user ID conflicts with an existing account.")
    now, day = utcnow(), records.when()
    for role, (phone, name, community, organization) in PEOPLE.items():
        farmer = role in {"farmer", "crop"}
        db.add(User(id=user_id(role), phone=phone, full_name=name, hashed_password=get_password_hash(password_for(role, key)),
                    role=UserRole.FARMER if farmer else UserRole.INSTITUTIONAL_USER, status=AccountStatus.ACTIVE))
    db.flush()
    for role, (_phone, _name, community, organization) in PEOPLE.items():
        db.add(Profile(user_id=user_id(role), role=role, district=DISTRICT, community=community,
                       farm_name=organization if role == "farmer" else None,
                       species=["cattle", "goats", "poultry"] if role == "farmer" else [],
                       organization=None if role in {"farmer", "crop"} else organization,
                       onboarding_complete=True, privacy_accepted_at=now,
                       notification_preferences=dict.fromkeys(DEFAULT_PREFERENCES, True)))
        audit(db, user_id(role), "pitch.account.provisioned", "account", user_id(role), context={"role": role})
    db.flush()
    farmer = Actor(user_id("farmer"), "farmer", DISTRICT)
    crop = Actor(user_id("crop"), "crop", DISTRICT)
    farm = records.create_farm(db, farmer, FarmCreate(name=PEOPLE["farmer"][3], district=DISTRICT,
                                community="Kuru", species=["cattle", "goats", "poultry"]))
    crop_farm = records.create_farm(db, crop, FarmCreate(name=PEOPLE["crop"][3], district=DISTRICT, community="Gyel"))
    cows = records.create_animal(db, farmer, farm.id, AnimalCreate(idempotency_key="pitch-cows", species="cattle",
               name="Kuru Ridge cattle herd", kind="group", count=17, acquired_on=day-timedelta(days=32)))
    goats = records.create_animal(db, farmer, farm.id, AnimalCreate(idempotency_key="pitch-goats", species="goats",
               name="West paddock goats", kind="group", count=26, acquired_on=day-timedelta(days=32)))
    hens = records.create_animal(db, farmer, farm.id, AnimalCreate(idempotency_key="pitch-hens", species="poultry",
               name="Kuru Ridge layers", kind="group", count=56, acquired_on=day-timedelta(days=32)))
    cow = records.create_animal(db, farmer, farm.id, AnimalCreate(idempotency_key="pitch-zuma", species="cattle",
               name="Zuma", kind="individual", identifier="KR-018", issuer="Kuru Ridge", sex="female",
               weight_kg=351, acquired_on=day-timedelta(days=32)))
    buck = records.create_animal(db, farmer, farm.id, AnimalCreate(idempotency_key="pitch-sable", species="goats",
               name="Sable", kind="individual", identifier="KR-027", issuer="Kuru Ridge", sex="male",
               weight_kg=37, acquired_on=day-timedelta(days=32)))
    stock = records.create_stock(db, farmer, farm.id, FeedStockCreate(idempotency_key="pitch-feed-stock",
                                 name="Dry forage mix", unit="kg", reorder_level=160))
    layer_feed = records.create_stock(db, farmer, farm.id, FeedStockCreate(idempotency_key="pitch-layer-stock",
                                      name="Layer mash", unit="kg", reorder_level=60))

    def post(actor, target, label, offset, **fields):
        return records.create_record(db, actor, target.id, RecordCreate(idempotency_key="pitch-"+label,
                                     effective_on=day-timedelta(days=offset), **fields))

    for item, label, quantity in ((stock, "forage", 790), (layer_feed, "layers", 310)):
        post(farmer, farm, label+"-opening", 30, activity="feed_stock_opening", stock_id=item.id, quantity=quantity)
    for offset in range(29, -1, -1):
        post(farmer, farm, f"feed-{offset}", offset, activity="feeding", stock_id=stock.id,
             animal_id=cows.id, quantity=23+offset%4, note="Morning roughage for the main herd.")
        post(farmer, farm, f"layer-feed-{offset}", offset, activity="feeding", stock_id=layer_feed.id,
             animal_id=hens.id, quantity=8+offset%2, note="Recorded after the morning feeding round.")
        post(farmer, farm, f"eggs-{offset}", offset, activity="production", animal_id=hens.id,
             quantity=40+offset%11, product="eggs", note="Collected on the morning and evening rounds.")
        if offset % 2 == 0:
            post(farmer, farm, f"milk-{offset}", offset, activity="production", animal_id=cow.id,
                 quantity=6+offset%3, product="milk", note="Morning milk recorded at the farm.")
        if offset % 7 == 1:
            post(farmer, farm, f"egg-sales-{offset}", offset, activity="income", amount=15600+offset*50,
                 paid=10000 if offset==1 else 15600+offset*50, note="Weekly egg supply to a neighbourhood retailer.")
    post(farmer, farm, "forage-delivery", 12, activity="feed_purchase", stock_id=stock.id, quantity=425,
         amount=51000, paid=51000, note="Forage delivered by a local supplier.")
    post(farmer, farm, "layer-delivery", 8, activity="feed_purchase", stock_id=layer_feed.id, quantity=110,
         amount=44000, paid=44000, note="Layer mash replenishment.")
    post(farmer, farm, "goat-births", 17, activity="birth", animal_id=goats.id, quantity=3,
         note="Three kids added to the west paddock herd.")
    post(farmer, farm, "routine-vet-visit", 14, activity="vaccination", animal_id=cows.id, quantity=17,
         amount=18500, paid=18500, note="Routine veterinary visit logged in the farm diary.")
    post(farmer, farm, "weight-zuma", 6, activity="weight", animal_id=cow.id, quantity=357,
         note="Measured before the morning feed.")
    post(farmer, farm, "water-delivery", 5, activity="expense", amount=3500, paid=3500,
         note="Water delivery to the holding pens.")
    for label, offset, activity, amount, note in (
        ("bed-prep", 26, "expense", 14500, "Crew prepared the field beds for dry-season vegetables."),
        ("seed", 22, "expense", 9500, "Seeds for leafy greens and onions."),
        ("irrigation", 14, "expense", 6600, "Pump fuel and irrigation hose repairs."),
        ("greens-sale", 7, "income", 19800, "Leafy greens sold to a market buyer."),
        ("onion-sale", 2, "income", 27500, "Onions delivered to a Bukuru market stall."),
    ):
        # The normal crop workspace does not permit livestock record writes.
        # These fictional crop entries initialize finance history only.
        row = records.record(db, crop, crop_farm, activity=activity, day=day-timedelta(days=offset), note=note)
        records.money(db, crop, row, activity, amount, amount)
    market(db, now, goats.id)
    institutional(db, now, farm.id, cow.id, buck.id)
    audit(db, user_id("farmer"), MARKER, "pitch_dataset", context={"classification": "fictional", "roles": sorted(PEOPLE)})
    db.flush()
    return True


def market(db, now, goats_id):
    org_id = uid("partner-org")
    db.execute(organizations.insert().values(id=org_id, name=PEOPLE["partner"][3],
               name_key=PEOPLE["partner"][3].casefold(), district=DISTRICT, status="approved",
               created_by=user_id("partner"), reviewed_by=user_id("value"),
               decision_reason="Fictional organization for the pitch."))
    db.execute(members.insert().values(organization_id=org_id, user_id=user_id("partner")))
    offers = (
        ("composted-cattle", "Composted cattle manure", "manure", "Cattle manure", "bags", "Kuru", 40, 2300,
         "Mature, screened compost in 25 kg bags. Farm-gate collection available.", "farmer", None),
        ("goat-manure", "Bagged goat manure", "manure", "Goat manure", "bags", "Kuru", 28, 1950,
         "Dry and loose in 20 kg bags. Suitable for growers collecting smaller quantities.", "farmer", None),
        ("poultry-litter", "Composted poultry litter", "manure", "Poultry litter", "bags", "Kuru", 20, 1700,
         "Composted in a covered bay and packed for collection.", "farmer", None),
        ("bulk-manure", "Bulk cattle manure for field beds", "manure", "Cattle manure", "tonnes", "Kuru", 3, 42000,
         "Loose compost sold by the tonne. Bring a truck and arrange loading.", "farmer", None),
        ("maize-stover", "Dry maize stover bales", "feed", "Crop residue", "bales", "Gyel", 55, 1800,
         "Dry, tied bales kept in a ventilated shed. Collection can be split over two trips.", "crop", None),
        ("groundnut-haulms", "Clean groundnut haulms", "feed", "Crop residue", "bags", "Gyel", 35, 3200,
         "Sun-dried leaves and stems, packed in 15 kg bags.", "crop", None),
        ("sorghum-straw", "Sorghum straw for livestock feed", "feed", "Crop residue", "bales", "Gyel", 24, 1450,
         "Tightly tied bales, stacked off the ground.", "crop", None),
        ("goat-lot", "West paddock goats for cooperative purchase", "livestock", "Goats", "head", "Kuru", 6, 71000,
         "Available for cooperative inspection and handover by arrangement.", "farmer", goats_id),
    )
    for index, (slug, title, resource, category, unit, location, qty, price, note, owner, animal) in enumerate(offers):
        posted = now-timedelta(days=index + 1)
        db.execute(listings.insert().values(id=uid(slug), owner_id=user_id(owner), title=f"{title} [Demo]",
                  district=DISTRICT, resource=resource, category=category, unit=unit,
                  location=location, condition=note, description="Contact the seller in L-PRES to agree collection.",
                  offered=qty, asking_price=price, status="active", animal_id=animal, catalogue_visible=True,
                  created_at=posted, updated_at=posted))
    for slug, offer, requester, owner, quantity, note, reply in (
        ("manure-request", "composted-cattle", "crop", "farmer", 12,
         "I need 12 bags for the onion beds. Can I collect in two trips?",
         "Yes, we can set aside six bags per trip. Let me know your preferred times."),
        ("feed-request", "maize-stover", "farmer", "crop", 15,
         "Are 15 bales available for collection at Gyel this week?",
         "Yes. The bales are in the covered shed at the usual farm gate."),
        ("partner-request", "goat-lot", "partner", "farmer", 4,
         "The cooperative would like to inspect four goats before agreeing a pickup.",
         "The west paddock lot is available. We can agree a time here."),
    ):
        engagement = uid(slug)
        db.execute(engagements.insert().values(id=engagement, listing_id=uid(offer), requester_id=user_id(requester),
                   organization_id=org_id if requester == "partner" else None, quantity=quantity,
                   status="requested", message=note, created_at=now-timedelta(days=1), updated_at=now))
        thread = grant_conversation(db, "trade_engagement", engagement, [user_id(requester), user_id(owner)], title="Exchange · "+offer.replace("-", " "))
        send_message(db, user_id(requester), thread, note, [])
        send_message(db, user_id(owner), thread, reply, [])
    db.execute(complaints.insert().values(id=uid("market-complaint"), listing_id=uid("maize-stover"),
               engagement_id=uid("feed-request"), reporter_id=user_id("farmer"), respondent_id=user_id("crop"),
               district=DISTRICT, category="collection", detail="Fictional review: request a clearer pickup window.",
               status="submitted"))


def institutional(db, now, farm_id, cow_id, buck_id):
    old = now-timedelta(days=3)
    db.add(IllnessReport(id=uid("report"), farmer_id=user_id("farmer"), farm_id=farm_id, animal_id=cow_id,
                         district=DISTRICT, locality="Kuru", symptoms="Reduced appetite after the morning round.",
                         affected_count=1, mortality_count=0, onset_at=old, urgency="routine",
                         description="Fictional observation for practice; no diagnosis.", risk_flags=[], attachment_ids=[]))
    db.flush()
    db.add(HealthCase(id=uid("case"), report_id=uid("report"), officer_id=user_id("health"),
                      extension_id=user_id("extension"), status="submitted", clinical_status="not_evaluated"))
    db.add(IlmsFarmAssignment(farm_id=farm_id, user_id=user_id("extension"), assigned_by=user_id("coordinator")))
    # Only the seeded farm is authorized and there are no coordinates to reveal.
    db.add(TrackingGrant(farm_id=farm_id, officer_id=user_id("security"),
                         precise=False, granted_by=user_id("farmer"), granted_at=old))
    db.add_all([ExtensionAssignment(id=uid("assignment/"+role), farmer_id=user_id(role),
                worker_id=user_id("extension"), district=DISTRICT, assigned_by=user_id("coordinator"))
                for role in ("farmer", "crop")])
    db.add(SupportRequest(id=uid("support"), farmer_id=user_id("crop"), worker_id=user_id("extension"),
                          district=DISTRICT, category="records", status="assigned",
                          description="Help setting up a weekly log of produce sales and farm inputs."))
    db.add(SecurityIncident(id=uid("incident"), farm_id=farm_id, animal_id=buck_id, reported_by=user_id("farmer"),
                             kind="missing", quantity=1, status="reported", observed_at=old,
                             reported_at=old, updated_at=old))
    db.flush()
    db.add(ExtensionActivity(id=uid("visit"), farmer_id=user_id("crop"), worker_id=user_id("extension"),
                             district=DISTRICT, support_id=uid("support"), kind="visit", title="Dry-season record-keeping visit",
                             note="Review the farm input log and collection schedule.", status="pending",
                             due_at=now+timedelta(days=2)))



def verify_fixture(key):
    from app.main import app

    base = "/api/v1/ilms"
    with SessionLocal() as db:
        records_count = db.scalar(select(func.count()).select_from(IlmsFarmRecord).where(
            IlmsFarmRecord.actor_id == user_id("farmer")))
        if records_count < 100:
            raise RuntimeError("Pitch dataset is missing its historic record trail.")
    with TestClient(app) as client:
        if client.get("/ready").status_code != 200:
            raise RuntimeError("Pitch database schema is not ready.")
        for role, (phone, _name, _community, _organization) in PEOPLE.items():
            res = client.post(base+"/auth/login", json={"phone":phone, "password":password_for(role, key)})
            if res.status_code != 200:
                raise RuntimeError(f"Pitch login failed for role {role}.")
            data = res.json()
            identity = data["session"]
            if role in BROWSER_ROLES:
                if identity["role"] != BROWSER_ROLES[role]:
                    raise RuntimeError(f"Pitch role mismatch for {role}.")
            elif identity["domainRole"] != role:
                raise RuntimeError(f"Pitch staff role mismatch for {role}.")
            if not identity["onboardingComplete"]:
                raise RuntimeError(f"Pitch onboarding is incomplete for {role}.")
            headers = {"Authorization":"Bearer "+data["accessToken"]}
            if role in {"farmer", "crop", "partner"}:
                out = client.get(base+"/trade/listings", headers=headers)
                expected = {"farmer":"feed", "crop":"manure", "partner":"livestock"}[role]
                if out.status_code != 200 or not any(row["resource"] == expected for row in out.json()["items"]):
                    raise RuntimeError(f"Pitch marketplace did not expose {expected} to {role}.")
                out = client.get(base+"/conversations", headers=headers)
                if out.status_code != 200 or not out.json()["items"]:
                    raise RuntimeError(f"Pitch exchange conversation unavailable for {role}.")
            scoped = {
                "extension": "/extension/assignments", "coordinator": "/extension/assignments",
                "health": "/health/cases", "supervisor": "/health/cases",
                "value": "/trade/complaints", "security": "/tracking/farms",
            }.get(role)
            if scoped:
                out = client.get(base+scoped, headers=headers)
                if out.status_code != 200 or not out.json()["items"]:
                    raise RuntimeError(f"Pitch workspace fixture unavailable for {role} ({out.status_code}).")
            if role in ROLE_PERMISSIONS and not ROLE_PERMISSIONS[role].issubset(identity["permissions"]):
                raise RuntimeError(f"Pitch role permissions missing for {role}.")
            if client.post(base+"/auth/logout", headers=headers).status_code != 204:
                raise RuntimeError(f"Pitch sign-out failed for {role}.")


def disable(db):
    db.execute(text("SELECT pg_advisory_xact_lock(1073019045)"))
    if not db.scalar(select(AuditEvent.id).where(AuditEvent.action == MARKER, AuditEvent.actor_id == user_id("farmer"))):
        raise RuntimeError("No registered pitch dataset to disable.")
    ids = [user_id(role) for role in PEOPLE]
    db.execute(update(User).where(User.id.in_(ids)).values(status=AccountStatus.SUSPENDED))
    db.execute(update(AuthSession).where(AuthSession.user_id.in_(ids), AuthSession.revoked_at.is_(None)).values(revoked_at=utcnow()))
    db.execute(update(listings).where(listings.c.owner_id.in_(ids), listings.c.status.in_(["active", "paused", "draft"]))
                .values(status="closed", updated_at=utcnow()))
    audit(db, user_id("farmer"), "pitch.seed.disabled", "pitch_dataset")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--migrate", action="store_true")
    parser.add_argument("--production", action="store_true")
    parser.add_argument("--disable", action="store_true")
    args = parser.parse_args()
    guard_target(args.production)
    if args.production and args.migrate:
        raise SystemExit("Pitch fixture setup must not migrate production.")
    key = os.environ.get("ILMS_PITCH_PASSWORD_KEY", "")
    if not args.disable and len(key) < 32:
        raise SystemExit("Set a private ILMS_PITCH_PASSWORD_KEY secret of at least 32 characters.")
    if args.migrate:
        command.upgrade(alembic_config(), "head")
    with SessionLocal.begin() as db:
        if not schema_ready(db.connection()):
            raise SystemExit("Pitch schema is not at the exact Alembic head.")
        if args.disable:
            disable(db)
            print("Suspended the nine pitch identities, revoked their sessions, and closed their listings.")
            return
        created = seed(db, key, args.production)
        if seed(db, key, args.production):
            raise RuntimeError("The pitch seed must be idempotent.")
    verify_fixture(key)
    print("Verified all nine non-admin pitch roles, a month of records and routed exchange listings and messages."
          + (" New fictional dataset seeded." if created else " Existing dataset preserved."))


if __name__ == "__main__":
    main()
