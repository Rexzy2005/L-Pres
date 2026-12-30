"""Synthetic dashboard records and SQL checks. CI only; no institutional data."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal
from uuid import uuid4
import json
import sys
import urllib.request

from sqlalchemy import insert, select, text

from app.core.security import get_password_hash
from app.ilms.gps_models import SecurityIncident, TrackerDevice, TrackingGrant
from app.ilms.health.models import (
    DiseaseAdvisory, ExtensionActivity, ExtensionAssignment, HealthCase, IllnessReport, SupportRequest,
)
from app.ilms.identity_models import Profile, ScopeGrant
from app.ilms.records_models import IlmsAnimal, IlmsFarm, IlmsFarmRecord, IlmsFeedStock, IlmsFinancialEntry
from app.ilms.trade_models import engagements, listings, members, organizations
from app.ilms.workspace_summary import naira
from app.models.user import User
from app.shared.enums import AccountStatus, UserRole

PASSWORD = "isolated-ci-only-password"
NOW = datetime.now(timezone.utc)


def person(db, phone, role, district, name):
    account_role = UserRole.ADMIN if role == "admin" else (
        UserRole.FARMER if role in {"farmer", "crop", "partner"} else UserRole.INSTITUTIONAL_USER
    )
    user = User(full_name=name, phone=phone, hashed_password=get_password_hash(PASSWORD),
                role=account_role, status=AccountStatus.ACTIVE)
    db.add(user)
    db.flush()
    db.add(Profile(user_id=user.id, role=role, district=district, privacy_accepted_at=NOW,
                   onboarding_complete=True, species=[], notification_preferences={}, language="English"))
    db.flush()
    return user


def grant(db, user_id, granter_id, permission, district):
    db.add(ScopeGrant(user_id=user_id, granted_by=granter_id, permission=permission, district=district, created_at=NOW))


def farm(db, owner_id, name, district, farm_type="livestock", active=True):
    row = IlmsFarm(owner_id=owner_id, name=name, district=district, community="CI", farm_type=farm_type,
                   active=active, preferences={})
    db.add(row)
    db.flush()
    return row


def animal(db, farm_id, name, species="cattle", kind="individual", status="active", count=0):
    row = IlmsAnimal(farm_id=farm_id, name=name, species=species, kind=kind, status=status,
                     unidentified_count=0 if kind == "individual" else count, attributes={})
    db.add(row)
    db.flush()
    return row


def device(db, farm_id, serial):
    db.add(TrackerDevice(farm_id=farm_id, serial=serial, capabilities=["coordinates"], status="active",
                         credential_epoch=NOW, created_at=NOW, rate_hits=0))


def incident(db, farm_id, animal_id, reporter_id, status):
    db.add(SecurityIncident(farm_id=farm_id, animal_id=animal_id, reported_by=reporter_id, kind="missing",
                            quantity=1, status=status, observed_at=NOW, reported_at=NOW, updated_at=NOW))


def money(db, farm_id, actor_id, amount, settled, direction="income"):
    record = IlmsFarmRecord(farm_id=farm_id, actor_id=actor_id, activity="sale" if direction == "income" else "expense", effective_on=NOW.date(),
                            quantity=Decimal("1"), population_delta=0, attributes={})
    db.add(record)
    db.flush()
    db.add(IlmsFinancialEntry(farm_id=farm_id, record_id=record.id, direction=direction,
                              amount=Decimal(amount), settled=Decimal(settled)))


def illness(db, farmer_id, holding, subject, district, status):
    report = IllnessReport(farmer_id=farmer_id, farm_id=holding.id, animal_id=subject.id, district=district,
                           symptoms="CI cough", affected_count=1, mortality_count=0, onset_at=NOW,
                           urgency="routine", risk_flags=[], attachment_ids=[], created_at=NOW)
    db.add(report)
    db.flush()
    db.add(HealthCase(report_id=report.id, status=status, clinical_status="not_evaluated", created_at=NOW))
    return report


def assignment(db, farmer_id, worker_id, district, assigned_by, ended=False):
    db.add(ExtensionAssignment(farmer_id=farmer_id, worker_id=worker_id, district=district, assigned_by=assigned_by,
                               ended_at=NOW if ended else None, created_at=NOW))


def support(db, farmer_id, worker_id, district, status):
    db.add(SupportRequest(farmer_id=farmer_id, worker_id=worker_id, district=district, category="feeding",
                          description="CI support", status=status, created_at=NOW))


def activity(db, farmer_id, worker_id, district):
    db.add(ExtensionActivity(farmer_id=farmer_id, worker_id=worker_id, district=district, kind="visit",
                             title="CI visit", status="pending", created_at=NOW))


def listing(db, owner_id, district, title, resource, status, animal_id=None, offered="5", reserved="0", completed="0"):
    identifier = uuid4()
    db.execute(insert(listings).values(
        id=identifier, owner_id=owner_id, animal_id=animal_id, district=district, title=title, resource=resource,
        category="CI category", unit="head" if resource == "livestock" else "kg", location="CI handoff",
        condition="Stored for the CI fixture", offered=Decimal(offered), reserved=Decimal(reserved),
        completed=Decimal(completed), status=status, created_at=NOW, updated_at=NOW, catalogue_visible=False,
    ))
    return identifier


def engagement(db, listing_id, requester_id, status):
    db.execute(insert(engagements).values(
        id=uuid4(), listing_id=listing_id, requester_id=requester_id, quantity=Decimal("1"), status=status,
        created_at=NOW, updated_at=NOW,
    ))


def organisation(db, name, district, status, created_by, member_id=None):
    identifier = uuid4()
    db.execute(insert(organizations).values(
        id=identifier, name=name, name_key=name.lower(), district=district, status=status, created_by=created_by,
        created_at=NOW, updated_at=NOW,
    ))
    if member_id:
        db.execute(insert(members).values(
            id=uuid4(), organization_id=identifier, user_id=member_id, active=True, updated_at=NOW,
        ))
    return identifier


def one(db, statement, **params):
    return db.execute(text(statement), params).scalar_one()


def seed(db):
    phones = {
        "farmer": "08090000001", "crop": "08090000002", "partner": "08090000003",
        "partner_pending": "08090000004", "extension": "08090000005", "health": "08090000006",
        "supervisor": "08090000007", "value": "08090000008", "coordinator": "08090000009",
        "security": "08090000010", "admin": "08090000011",
    }
    districts = {
        "farmer": "Jos South", "crop": "Jos South", "partner": "Jos South", "partner_pending": "Jos South",
        "extension": "Jos East", "health": "Jos South", "supervisor": "Pankshin", "value": "Shendam",
        "coordinator": "Langtang North", "security": "Bassa", "admin": "Barkin Ladi",
    }
    users = {role: person(db, phone, "partner" if role == "partner_pending" else role, districts[role], role)
             for role, phone in phones.items()}
    holder = person(db, "08090000012", "farmer", "Mikang", "holder")
    outsider = person(db, "08090000013", "farmer", "Bokkos", "outsider")
    admin_id = users["admin"].id
    # A legacy grant is not worker coverage. Worker detail and summary must agree.
    grant(db, users["extension"].id, admin_id, "manage-extension", "Riyom")
    grant(db, users["health"].id, admin_id, "review-health", "Mangu")
    grant(db, users["supervisor"].id, admin_id, "institutional-reports", "Kanke")
    grant(db, users["value"].id, admin_id, "moderate-market", "Qua'an Pan")
    grant(db, users["coordinator"].id, admin_id, "manage-extension", "Langtang South")
    grant(db, users["admin"].id, admin_id, "manage-accounts", "Bassa")
    grant(db, users["admin"].id, admin_id, "manage-organizations", "Bokkos")

    north = farm(db, users["farmer"].id, "North holding", "Jos South")
    south = farm(db, users["farmer"].id, "South holding", "Jos South")
    inactive = farm(db, users["farmer"].id, "Closed holding", "Jos South", active=False)
    crop_holding = farm(db, users["farmer"].id, "Residue holding", "Jos South", farm_type="crop")
    foreign = farm(db, holder.id, "Other holding", "Jos South")
    for holding, names in (
        (north, [("North cow", "cattle", "individual", "active", 0), ("North bull", "cattle", "individual", "active", 0),
                 ("North flock", "goats", "group", "active", 7), ("North sold", "cattle", "individual", "sold", 0)]),
        (south, [("South cow", "cattle", "individual", "active", 0)]),
        (inactive, [("Closed cow", "cattle", "individual", "active", 0)]),
        (crop_holding, [("Residue cow", "cattle", "individual", "active", 0)]),
        (foreign, [("Foreign cow", "cattle", "individual", "active", 0)]),
    ):
        for name, species, kind, status, count in names:
            animal(db, holding.id, name, species, kind, status, count)
    money(db, north.id, users["farmer"].id, "1500.00", "1000.00")
    money(db, south.id, users["farmer"].id, "500.00", "500.00")
    money(db, south.id, users["farmer"].id, "2000000.00", "1234567.89", direction="expense")
    db.add(IlmsFeedStock(farm_id=north.id, name="Bran", name_normalized="bran", unit="kg",
                         balance=Decimal("1"), reorder_level=Decimal("5")))
    subjects = {row.name: row for row in db.scalars(select(IlmsAnimal)).all()}
    illness(db, users["farmer"].id, north, subjects["North cow"], "Jos East", "submitted")
    illness(db, users["farmer"].id, north, subjects["North bull"], "Jos East", "resolved")
    for holding, serial in ((north, "CI-N"), (south, "CI-S"), (inactive, "CI-X"), (crop_holding, "CI-C"), (foreign, "CI-F")):
        device(db, holding.id, serial)
    incident(db, north.id, subjects["North cow"].id, users["farmer"].id, "reported")
    incident(db, south.id, subjects["South cow"].id, users["farmer"].id, "under_review")
    incident(db, north.id, subjects["North sold"].id, users["farmer"].id, "recovered")
    incident(db, foreign.id, subjects["Foreign cow"].id, holder.id, "reported")

    def secured(name, district, serial, granted, revoked=False, statuses=("reported",)):
        holding = farm(db, holder.id, name, district)
        subject = animal(db, holding.id, name + " animal")
        device(db, holding.id, serial)
        if granted:
            db.add(TrackingGrant(farm_id=holding.id, officer_id=users["security"].id, precise=False,
                                 granted_by=admin_id, granted_at=NOW, revoked_at=NOW if revoked else None))
        for status in statuses:
            incident(db, holding.id, subject.id if status == statuses[0] else animal(db, holding.id, name + status).id,
                     holder.id, status)
        return holding

    secured("Granted north", "Bassa", "CI-SEC-1", True)
    secured("Granted south", "Bassa", "CI-SEC-2", True, statuses=("reported", "recovered"))
    secured("Revoked", "Bassa", "CI-SEC-3", True, revoked=True)
    secured("Ungranted", "Bassa", "CI-SEC-4", False)
    secured("Outside district", "Jos North", "CI-SEC-5", True)

    for district, status in (("Jos South", "submitted"), ("Mangu", "in_review"), ("Bokkos", "submitted")):
        holding = farm(db, holder.id, "Health " + district, district)
        illness(db, holder.id, holding, animal(db, holding.id, "Health " + district), district, status)
    for district, expires, status in (
        ("Jos South", NOW + timedelta(days=10), "published"),
        ("Mangu", NOW + timedelta(days=10), "published"),
        ("Jos South", NOW - timedelta(days=1), "published"),
        ("Bokkos", NOW + timedelta(days=10), "published"),
        ("Jos South", NOW + timedelta(days=10), "draft"),
    ):
        db.add(DiseaseAdvisory(title="CI warning " + district + status, source_name="CI", source_reference="CI-REF",
                               district=district, species=["cattle"], audience="farmers", severity="watch",
                               guidance="Synthetic guidance", status=status, expires_at=expires, drafted_by=admin_id,
                               created_at=NOW))

    extension_id, coordinator_id, holder_id = users["extension"].id, users["coordinator"].id, holder.id
    assignment(db, holder_id, extension_id, "Jos East", admin_id)
    assignment(db, holder_id, extension_id, "Riyom", admin_id)
    assignment(db, holder_id, extension_id, "Mangu", admin_id)
    assignment(db, holder_id, extension_id, "Jos East", admin_id, ended=True)
    assignment(db, holder_id, coordinator_id, "Langtang North", admin_id)
    assignment(db, holder_id, coordinator_id, "Langtang South", admin_id)
    assignment(db, holder_id, coordinator_id, "Langtang North", admin_id, ended=True)
    assignment(db, holder_id, coordinator_id, "Wase", admin_id)
    for worker, district, status in (
        (extension_id, "Jos East", "submitted"), (extension_id, "Riyom", "assigned"),
        (extension_id, "Jos East", "closed"), (coordinator_id, "Langtang North", "closed"),
        (extension_id, "Mangu", "submitted"), (extension_id, "Jos East", "resolved"),
        (coordinator_id, "Langtang North", "submitted"), (coordinator_id, "Langtang South", "assigned"),
        (coordinator_id, "Langtang South", "resolved"), (coordinator_id, "Wase", "submitted"),
    ):
        support(db, holder_id, worker, district, status)
    for worker, district in (
        (extension_id, "Jos East"), (extension_id, "Riyom"), (extension_id, "Mangu"),
        (coordinator_id, "Langtang North"), (coordinator_id, "Langtang South"), (coordinator_id, "Wase"),
    ):
        activity(db, holder_id, worker, district)

    pankshin = farm(db, holder.id, "Registry Pankshin", "Pankshin")
    animal(db, pankshin.id, "Registry cow")
    animal(db, pankshin.id, "Registry sold", status="sold")
    kanke = farm(db, holder.id, "Registry Kanke", "Kanke")
    animal(db, kanke.id, "Registry flock", kind="group", count=4)
    closed = farm(db, holder.id, "Registry closed", "Pankshin", active=False)
    animal(db, closed.id, "Registry closed cow")
    bokkos = farm(db, holder.id, "Registry Bokkos", "Bokkos")
    animal(db, bokkos.id, "Registry outside")

    crop_active = listing(db, users["crop"].id, "Jos South", "CI haulms", "feed", "active")
    listing(db, users["crop"].id, "Jos South", "CI stalks", "feed", "active")
    listing(db, users["crop"].id, "Jos South", "CI draft", "feed", "draft")
    engagement(db, crop_active, users["partner_pending"].id, "requested")
    market_animal = animal(db, foreign.id, "Market bull")
    market_two = animal(db, foreign.id, "Market heifer")
    exhausted = animal(db, foreign.id, "Market exhausted")
    own_animal = animal(db, foreign.id, "Partner own")
    offered_one = listing(db, holder.id, "Jos South", "CI bull", "livestock", "active", market_animal.id)
    listing(db, holder.id, "Jos South", "CI heifer", "livestock", "active", market_two.id)
    listing(db, holder.id, "Jos South", "CI exhausted", "livestock", "active", exhausted.id, offered="2", reserved="1", completed="1")
    listing(db, holder.id, "Jos South", "CI feed noise", "feed", "active")
    listing(db, users["partner"].id, "Jos South", "CI own livestock", "livestock", "active", own_animal.id)
    engagement(db, offered_one, users["partner"].id, "requested")
    shendam = listing(db, holder.id, "Shendam", "CI shendam feed", "feed", "active")
    pan = listing(db, holder.id, "Qua'an Pan", "CI pan manure", "manure", "paused")
    listing(db, holder.id, "Shendam", "CI shendam draft", "feed", "draft")
    wase = listing(db, holder.id, "Wase", "CI wase feed", "feed", "active")
    engagement(db, shendam, users["partner_pending"].id, "requested")
    engagement(db, pan, users["partner_pending"].id, "accepted")
    engagement(db, shendam, users["crop"].id, "declined")
    engagement(db, wase, users["partner_pending"].id, "requested")

    organisation(db, "CI approved market", "Jos South", "approved", admin_id, users["partner"].id)
    organisation(db, "CI pending market", "Jos South", "pending", admin_id, users["partner_pending"].id)
    for name, district in (("CI Barkin", "Barkin Ladi"), ("CI Bassa", "Bassa"), ("CI Bokkos", "Bokkos"), ("CI Wase", "Wase")):
        organisation(db, name, district, "approved", admin_id)

    thread = uuid4()
    db.execute(text("""
        INSERT INTO ilms_conversations (id, context_type, context_id, participant_key, title)
        VALUES (:id, 'support', :context, :key, 'CI thread')
    """), {"id": thread, "context": uuid4(), "key": "ci-dashboard"})
    db.execute(text("""
        INSERT INTO ilms_conversation_members (conversation_id, user_id, read_at) VALUES
        (:thread, :farmer, :farmer_read), (:thread, :crop, :crop_read)
    """), {"thread": thread, "farmer": users["farmer"].id, "crop": users["crop"].id,
           "farmer_read": NOW, "crop_read": NOW + timedelta(minutes=5)})
    for sender, at in (
        (users["crop"].id, NOW - timedelta(hours=2)),
        (users["crop"].id, NOW + timedelta(minutes=1)),
        (users["crop"].id, NOW + timedelta(minutes=2)),
        (users["farmer"].id, NOW + timedelta(minutes=3)),
    ):
        db.execute(text("""
            INSERT INTO ilms_messages (id, conversation_id, sender_id, body, created_at)
            VALUES (:id, :thread, :sender, 'CI message', :at)
        """), {"id": uuid4(), "thread": thread, "sender": sender, "at": at})
    for index in range(5):
        db.execute(text("""
            INSERT INTO ilms_notifications (id, recipient_id, kind, title, body, event_key)
            VALUES (:id, :user, 'ci', 'CI notice', 'Synthetic notice', :key)
        """), {"id": uuid4(), "user": users["farmer"].id, "key": f"ci-dashboard-{index}"})
    db.flush()
    return {"phones": phones, "ids": {role: user.id for role, user in users.items()}, "holder": holder.id, "outsider": outsider.id}


def assert_summary(db, role, seeded, body):
    metrics = {item["key"]: item for item in body["metrics"]}
    if role != "farmer" and "messages" in metrics:
        assert metrics["messages"]["value"] == "0"
        assert metrics["messages"]["detail"] == "Unread messages, not notifications"
    assert body["period"] == "Current records and every recorded amount. Not limited to today."
    assert "today's" not in body["period"].lower()
    for item in body["attention"]:
        if role in {"extension", "coordinator"}:
            assert item["href"] == "/workspace/support#request-" + item["id"]
        elif role in {"farmer", "security"} and item["title"] == "Livestock security report":
            assert item["href"] == "/workspace/tracking#incident-" + item["id"]
            assert " WAT · Ref " + item["id"][:8] in item["detail"]
            assert item["priority"]
        elif role in {"health", "farmer"} and item["id"] != "feed":
            assert item["href"] == "/workspace/health#case-" + item["id"]
    ids = seeded["ids"]

    def count(statement, **params):
        return int(one(db, statement, **params))

    if role == "farmer":
        owner = ids["farmer"]
        head = count("""
            SELECT coalesce(sum(CASE WHEN a.kind = 'individual' THEN 1 ELSE a.unidentified_count END), 0)
            FROM ilms_animals a JOIN ilms_farms f ON f.id = a.farm_id
            WHERE f.owner_id = :owner AND f.active AND f.farm_type = 'livestock' AND a.status = 'active'
        """, owner=owner)
        income = one(db, """
            SELECT coalesce(sum(e.settled), 0) FROM ilms_financial_entries e
            JOIN ilms_farms f ON f.id = e.farm_id
            WHERE f.owner_id = :owner AND f.active AND f.farm_type = 'livestock' AND e.direction = 'income'
        """, owner=owner)
        paid = one(db, """
            SELECT coalesce(sum(e.settled), 0) FROM ilms_financial_entries e
            JOIN ilms_farms f ON f.id = e.farm_id
            WHERE f.owner_id = :owner AND f.active AND f.farm_type = 'livestock' AND e.direction = 'expense'
        """, owner=owner)
        outstanding = one(db, """
            SELECT coalesce(sum(e.amount - e.settled), 0) FROM ilms_financial_entries e
            JOIN ilms_farms f ON f.id = e.farm_id
            WHERE f.owner_id = :owner AND f.active AND f.farm_type = 'livestock' AND e.direction = 'income'
        """, owner=owner)
        cases = count("""
            SELECT count(*) FROM ilms_health_cases c JOIN ilms_illness_reports r ON r.id = c.report_id
            WHERE r.farmer_id = :owner AND c.status <> 'resolved'
        """, owner=owner)
        devices = count("""
            SELECT count(*) FROM ilms_tracker_devices d JOIN ilms_farms f ON f.id = d.farm_id
            WHERE f.owner_id = :owner AND f.active AND f.farm_type = 'livestock'
        """, owner=owner)
        incidents = count("""
            SELECT count(*) FROM ilms_security_incidents i JOIN ilms_farms f ON f.id = i.farm_id
            WHERE f.owner_id = :owner AND f.active AND f.farm_type = 'livestock' AND i.status IN ('reported','under_review','follow_up')
        """, owner=owner)
        messages = count("""
            SELECT coalesce(sum(thread.unread), 0) FROM (
                SELECT (SELECT count(*) FROM ilms_messages msg
                        WHERE msg.conversation_id = c.id AND msg.sender_id <> :owner
                          AND (m.read_at IS NULL OR msg.created_at > m.read_at)) AS unread
                FROM ilms_conversation_members m JOIN ilms_conversations c ON c.id = m.conversation_id
                WHERE m.user_id = :owner
            ) thread
        """, owner=owner)
        notices = count("SELECT count(*) FROM ilms_notifications WHERE recipient_id = :owner AND read_at IS NULL", owner=owner)
        assert (head, cases, devices, incidents, messages, notices) == (10, 1, 2, 2, 2, 5)
        assert metrics["livestock"]["value"] == str(head)
        assert metrics["income"]["value"] == naira(income) == "₦1,500.00"
        assert metrics["expense"]["value"] == naira(paid) == "₦1,234,567.89"
        assert metrics["difference"]["value"] == naira(income - paid) == "-₦1,233,067.89"
        assert metrics["outstanding"]["value"] == naira(outstanding) == "₦500.00"
        assert metrics["illness"]["value"] == "1"
        assert metrics["trackers"]["value"] == "2"
        assert metrics["incidents"]["value"] == "2"
        assert metrics["messages"]["value"] == "2"
        assert metrics["messages"]["detail"] == "Unread messages, not notifications"
        assert "All 2 active livestock farms" in body["scope"]
        assert any(item["title"] == "Feed stock is low" for item in body["attention"])
        return

    if role == "partner_pending":
        assert metrics["listings"]["available"] is False and metrics["listings"]["value"] == ""
        assert metrics["requests"]["available"] is False and metrics["requests"]["value"] == ""
        assert "0" not in {metrics["listings"]["value"], metrics["requests"]["value"]}
        return

    if role == "crop":
        listings_count = count("""
            SELECT count(*) FROM ilms_trade_listings WHERE owner_id = :owner AND status = 'active'
        """, owner=ids["crop"])
        requests = count("""
            SELECT count(*) FROM ilms_trade_engagements e JOIN ilms_trade_listings l ON l.id = e.listing_id
            WHERE e.status IN ('requested','accepted') AND (l.owner_id = :owner OR e.requester_id = :owner)
        """, owner=ids["crop"])
        assert (listings_count, requests) == (2, 1)
        assert metrics["listings"]["value"] == "2" and metrics["requests"]["value"] == "1"
        return

    if role == "partner":
        eligible = count("""
            SELECT count(*) FROM ilms_trade_listings
            WHERE owner_id <> :owner AND resource = 'livestock' AND status = 'active' AND offered > reserved + completed
        """, owner=ids["partner"])
        requests = count("""
            SELECT count(*) FROM ilms_trade_engagements e JOIN ilms_trade_listings l ON l.id = e.listing_id
            WHERE e.status IN ('requested','accepted') AND (l.owner_id = :owner OR e.requester_id = :owner)
        """, owner=ids["partner"])
        assert (eligible, requests) == (2, 1)
        assert metrics["listings"]["value"] == "2" and metrics["requests"]["value"] == "1"
        return

    if role == "extension":
        worker = ids["extension"]
        assignments = count("""
            SELECT count(*) FROM ilms_extension_assignments
            WHERE worker_id = :worker AND ended_at IS NULL AND district = 'Jos East'
        """, worker=worker)
        requests = count("""
            SELECT count(*) FROM ilms_support_requests
            WHERE worker_id = :worker AND status NOT IN ('resolved','closed') AND district = 'Jos East'
        """, worker=worker)
        activities = count("""
            SELECT count(*) FROM ilms_extension_activities
            WHERE worker_id = :worker AND district = 'Jos East'
        """, worker=worker)
        assert (assignments, requests, activities) == (1, 1, 1)
        assert metrics["assignments"]["value"] == str(assignments)
        assert metrics["requests"]["value"] == str(requests)
        assert metrics["activities"]["value"] == str(activities)
        assert len(body["attention"]) == requests
        assert "Jos East" in body["scope"] and "Riyom" not in body["scope"] and "Mangu" not in body["scope"]
        return

    if role == "coordinator":
        assignments = count("""
            SELECT count(*) FROM ilms_extension_assignments
            WHERE ended_at IS NULL AND district IN ('Langtang North','Langtang South')
        """)
        requests = count("""
            SELECT count(*) FROM ilms_support_requests
            WHERE status NOT IN ('resolved','closed') AND district IN ('Langtang North','Langtang South')
        """)
        activities = count("""
            SELECT count(*) FROM ilms_extension_activities
            WHERE district IN ('Langtang North','Langtang South')
        """)
        assert (assignments, requests, activities) == (2, 2, 2)
        assert metrics["requests"]["value"] == str(requests)
        assert len(body["attention"]) == requests
        assert "Langtang North" in body["scope"] and "Langtang South" in body["scope"] and "Wase" not in body["scope"]
        assert metrics["assignments"]["value"] == "2"
        return

    if role == "health":
        cases = count("""
            SELECT count(*) FROM ilms_health_cases c JOIN ilms_illness_reports r ON r.id = c.report_id
            WHERE c.status <> 'resolved' AND r.district IN ('Jos South','Mangu')
        """)
        outside = count("""
            SELECT count(*) FROM ilms_health_cases c JOIN ilms_illness_reports r ON r.id = c.report_id
            WHERE c.status <> 'resolved' AND r.district = 'Bokkos'
        """)
        advisories = count("""
            SELECT count(*) FROM ilms_disease_advisories
            WHERE status = 'published' AND expires_at > now() AND district IN ('Jos South','Mangu')
        """)
        assert (cases, outside, advisories) == (2, 1, 2)
        assert metrics["illness"]["value"] == "2" and metrics["warnings"]["value"] == "2"
        assert "Jos South" in body["scope"] and "Mangu" in body["scope"] and "Bokkos" not in body["scope"]
        return

    if role == "supervisor":
        farms = count("SELECT count(*) FROM ilms_farms WHERE active AND district IN ('Pankshin','Kanke')")
        entries = count("""
            SELECT count(*) FROM ilms_animals a JOIN ilms_farms f ON f.id = a.farm_id
            WHERE f.active AND f.district IN ('Pankshin','Kanke')
        """)
        head = count("""
            SELECT coalesce(sum(CASE WHEN a.kind = 'individual' THEN 1 ELSE a.unidentified_count END), 0)
            FROM ilms_animals a JOIN ilms_farms f ON f.id = a.farm_id
            WHERE f.active AND f.district IN ('Pankshin','Kanke') AND a.status = 'active'
        """)
        outside = count("SELECT count(*) FROM ilms_farms WHERE active AND district = 'Bokkos'")
        assert (farms, entries, head) == (2, 3, 5) and outside >= 1
        assert metrics["farms"]["value"] == "2"
        assert metrics["entries"]["value"] == "3"
        assert metrics["livestock"]["value"] == "5"
        assert "Pankshin" in body["scope"] and "Kanke" in body["scope"] and "Bokkos" not in body["scope"]
        return

    if role == "value":
        published = count("""
            SELECT count(*) FROM ilms_trade_listings
            WHERE status <> 'draft' AND district IN ('Shendam','Qua''an Pan')
        """)
        waiting = count("""
            SELECT count(*) FROM ilms_trade_engagements e JOIN ilms_trade_listings l ON l.id = e.listing_id
            WHERE e.status IN ('requested','accepted') AND l.district IN ('Shendam','Qua''an Pan')
        """)
        assert (published, waiting) == (2, 2)
        assert metrics["listings"]["value"] == "2" and metrics["requests"]["value"] == "2"
        assert "Shendam" in body["scope"] and "Qua'an Pan" in body["scope"] and "Wase" not in body["scope"]
        return

    if role == "security":
        officer = ids["security"]
        devices = count("""
            SELECT count(*) FROM ilms_tracker_devices d
            JOIN ilms_farms f ON f.id = d.farm_id
            JOIN ilms_tracking_grants g ON g.farm_id = f.id
            WHERE g.officer_id = :officer AND g.revoked_at IS NULL AND f.district = 'Bassa'
        """, officer=officer)
        incidents = count("""
            SELECT count(*) FROM ilms_security_incidents i
            JOIN ilms_farms f ON f.id = i.farm_id
            JOIN ilms_tracking_grants g ON g.farm_id = f.id
            WHERE g.officer_id = :officer AND g.revoked_at IS NULL AND f.district = 'Bassa'
              AND i.status IN ('reported','under_review','follow_up')
        """, officer=officer)
        excluded = count("""
            SELECT count(*) FROM ilms_tracker_devices d JOIN ilms_farms f ON f.id = d.farm_id
            WHERE f.district = 'Bassa' AND NOT EXISTS (
                SELECT 1 FROM ilms_tracking_grants g
                WHERE g.farm_id = f.id AND g.officer_id = :officer AND g.revoked_at IS NULL
            )
        """, officer=officer)
        assert (devices, incidents, excluded) == (2, 2, 2)
        assert metrics["trackers"]["value"] == "2" and metrics["incidents"]["value"] == "2"
        assert "2 assigned farms" in body["scope"] and "excluded" in body["scope"] and "Jos North" not in body["scope"]
        return

    if role == "admin":
        accounts = count("SELECT count(*) FROM ilms_profiles WHERE district IN ('Barkin Ladi','Bassa')")
        organisations = count("""
            SELECT count(*) FROM ilms_trade_organizations WHERE district IN ('Barkin Ladi','Bassa','Bokkos')
        """)
        hidden_accounts = count("SELECT count(*) FROM ilms_profiles WHERE district = 'Bokkos'")
        hidden_orgs = count("SELECT count(*) FROM ilms_trade_organizations WHERE district = 'Wase'")
        assert accounts == 2 and hidden_accounts == 1 and hidden_orgs == 1 and organisations == 3
        assert metrics["accounts"]["value"] == "2" and metrics["organisations"]["value"] == "3"
        assert metrics["accounts"]["available"] and metrics["organisations"]["available"]
        return

    raise AssertionError(role)


def main():
    from app.database.session import SessionLocal
    with SessionLocal() as db:
        seeded = seed(db)
        db.commit()
        report = {}
        for role, phone in seeded["phones"].items():
            signed = request("POST", "/auth/login", {"phone": phone, "password": PASSWORD})
            body = request("GET", "/workspace/summary", token=signed["accessToken"])
            assert_summary(db, role, seeded, body)
            report[role] = {"phone": phone, "period": body["period"], "scope": body["scope"], "metrics": body["metrics"],
                            "attention": body["attention"]}
        json.dump(report, sys.stdout)


def request(method, path, payload=None, token=None):
    data = None if payload is None else json.dumps(payload).encode()
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request("http://127.0.0.1:8011/api/v1/ilms" + path, data=data, method=method, headers=headers)
    with urllib.request.urlopen(req) as response:
        return json.load(response)


if __name__ == "__main__":
    main()
