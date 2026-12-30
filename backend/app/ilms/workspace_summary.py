"""One authorized workspace summary. Counts use the full scope, not a page of records."""

from datetime import datetime, timezone
from decimal import Decimal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field
from sqlalchemy import case, func, select, text
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.ilms.access import DISTRICTS, Actor, get_actor
from app.ilms.comms.messaging import CONVERSATION_SCOPE
from app.ilms.gps_models import SecurityIncident, TrackerDevice, TrackingGrant
from app.ilms.health.models import (
    DiseaseAdvisory, ExtensionActivity, ExtensionAssignment, HealthCase, IllnessReport, SupportRequest,
)
from app.ilms.health.service import support_scope
from app.ilms.identity_models import Profile
from app.ilms.institutional import ACCESS
from app.ilms.records_models import IlmsAnimal, IlmsFarm, IlmsFarmRecord, IlmsFeedStock, IlmsFinancialEntry, IlmsSpecies
from app.ilms.records_service import when
from app.ilms.tracker_status import position_counts
from app.ilms.trade_models import engagements, listings, members, organizations
from app.models.user import User

router = APIRouter(tags=["ILMS workspace summary"])
OPEN_INCIDENTS = ("reported", "under_review", "follow_up")
PERIOD = "Current records and every recorded amount. Not limited to today."


class Metric(BaseModel):
    key: str
    label: str
    value: str
    detail: str
    href: str
    available: bool = True


class Attention(BaseModel):
    id: str
    title: str
    detail: str
    href: str
    priority: bool = False


class Summary(BaseModel):
    scope: str
    period: str
    metrics: list[Metric]
    attention: list[Attention]
    clear: str
    upcoming: list[Attention] = Field(default_factory=list)
    recent: list[Attention] = Field(default_factory=list)


def naira(value) -> str:
    amount = Decimal(value or 0).quantize(Decimal("0.01"))
    negative = amount < 0
    whole, cents = f"{abs(amount):.2f}".split(".")
    pieces: list[str] = []
    while whole:
        pieces.append(whole[-3:])
        whole = whole[:-3]
    return ("-" if negative else "") + "₦" + ",".join(reversed(pieces)) + "." + cents


def metric(key, label, value, detail, href, available=True) -> Metric:
    return Metric(key=key, label=label, value=str(value) if available else "", detail=detail, href=href, available=available)


def named(districts: list[str]) -> str:
    if not districts:
        return "No local government area is assigned to this account."
    if len(districts) == 1:
        return districts[0]
    return ", ".join(districts[:-1]) + " and " + districts[-1]


def area_districts(actor: Actor, area: str) -> list[str]:
    permission, roles = ACCESS[area]
    found = []
    for district in sorted(DISTRICTS):
        home = actor.role in roles and actor.covers(district)
        granted = actor.can(permission, district)
        if actor.is_staff and (home or granted):
            found.append(district)
    return found


def unread_messages(db: Session, actor: Actor) -> int:
    query = """
        SELECT coalesce(sum(thread.unread), 0)
        FROM (
            SELECT (
                SELECT count(*) FROM ilms_messages msg
                WHERE msg.conversation_id = c.id AND msg.sender_id <> :user
                  AND (m.read_at IS NULL OR msg.created_at > m.read_at)
            ) AS unread
            FROM ilms_conversation_members m
            JOIN ilms_conversations c ON c.id = m.conversation_id
            WHERE m.user_id = :user AND """ + CONVERSATION_SCOPE + """
        ) thread
    """
    return int(db.execute(text(query), {"user": actor.user_id}).scalar_one())


def message_metric(db: Session, actor: Actor) -> Metric:
    return metric("messages", "Messages", unread_messages(db, actor), "Unread messages, not notifications", "/workspace/messages")


def livestock_farms(db: Session, actor: Actor):
    return select(IlmsFarm.id).where(
        IlmsFarm.owner_id == actor.user_id, IlmsFarm.active.is_(True), IlmsFarm.farm_type == "livestock"
    )


def headcount(db: Session, farms):
    total = func.sum(case((IlmsAnimal.kind == "individual", 1), else_=IlmsAnimal.unidentified_count))
    value = db.scalar(select(func.coalesce(total, 0)).where(IlmsAnimal.farm_id.in_(farms), IlmsAnimal.status == "active"))
    labels = db.execute(
        select(IlmsSpecies.label, func.coalesce(total, 0))
        .join(IlmsAnimal, IlmsAnimal.species == IlmsSpecies.code)
        .where(IlmsAnimal.farm_id.in_(farms), IlmsAnimal.status == "active")
        .group_by(IlmsSpecies.label)
        .order_by(IlmsSpecies.label)
    ).all()
    return int(value or 0), [f"{label} {int(count)}" for label, count in labels if int(count)]


def preview(db: Session, statement, limit=5):
    # Count before LIMIT, without fetching the entire authorized queue into Python.
    rows = db.execute(statement.add_columns(func.count().over().label("queue_total")).limit(limit)).all()
    return (rows[0].queue_total if rows else 0), rows


def open_cases(db: Session, condition, limit=5):
    priority = case((IllnessReport.urgency == "critical", 0), (IllnessReport.urgency == "urgent", 1), else_=2)
    return preview(db, select(
        HealthCase.id, IllnessReport.symptoms, HealthCase.status, IllnessReport.district, IllnessReport.urgency
    ).join(IllnessReport, IllnessReport.id == HealthCase.report_id).where(
        HealthCase.status != "resolved", condition
    ).order_by(priority, IllnessReport.created_at.desc(), HealthCase.id), limit)


def case_alert(row, district=False):
    area = f"{row.district} · " if district else ""
    return Attention(
        id=str(row.id), title=row.symptoms[:120], href=f"/workspace/health#case-{row.id}",
        detail=f"{area}Illness report · {row.status.replace('_', ' ')} · Reported as {row.urgency}",
        priority=row.urgency in {"critical", "urgent"},
    )


def incident_alert(row):
    stamp = row.reported_at.astimezone(ZoneInfo("Africa/Lagos")).strftime("%d %b %Y, %H:%M WAT")
    return Attention(id=str(row.id), title="Livestock security report",
                     detail=f"{row.status.replace('_', ' ').capitalize()} · {stamp} · Ref {str(row.id)[:8]}",
                     href=f"/workspace/tracking#incident-{row.id}", priority=True)


def record_preview(db: Session, farms, *, upcoming: bool) -> list[Attention]:
    rec = IlmsFarmRecord
    date_column = rec.follow_up_on if upcoming else rec.effective_on
    query = (select(rec.id, rec.activity, date_column.label("day"), IlmsFarm.name.label("holding"),
                    IlmsAnimal.name.label("animal"))
             .select_from(rec).join(IlmsFarm, IlmsFarm.id == rec.farm_id)
             .outerjoin(IlmsAnimal, (IlmsAnimal.id == rec.animal_id) & (IlmsAnimal.farm_id == rec.farm_id))
             .where(rec.farm_id.in_(farms)))
    if upcoming:
        query = query.where(rec.activity == "vaccination", rec.follow_up_on >= when(),
                            IlmsAnimal.status == "active").order_by(rec.follow_up_on, rec.id)
    else:
        query = query.order_by(rec.created_at.desc(), rec.id)
    return [Attention(id=str(row.id), title=row.activity.replace("_", " ").capitalize()
                      + (" · " + row.animal if row.animal else ""),
                      detail=row.day.strftime("%d %b %Y") + " · " + row.holding,
                      href=f"/workspace/records#record-{row.id}") for row in db.execute(query.limit(3))]


def farmer_summary(db: Session, actor: Actor) -> Summary:
    farms = livestock_farms(db, actor)
    farm_count = int(db.scalar(select(func.count()).select_from(farms.subquery())) or 0)
    head, species = headcount(db, farms)
    entry = IlmsFinancialEntry
    income, outstanding, paid = db.execute(select(
        func.coalesce(func.sum(entry.settled).filter(entry.direction == "income"), 0),
        func.coalesce(func.sum(entry.amount - entry.settled).filter(entry.direction == "income"), 0),
        func.coalesce(func.sum(entry.settled).filter(entry.direction == "expense"), 0),
    ).where(entry.farm_id.in_(farms))).one()
    cases_total, cases = open_cases(db, IllnessReport.farmer_id == actor.user_id, 4)
    devices = position_counts(db, farms=farms)
    position_detail = (f"Positions: {devices['recent']} recent · {devices['stale']} stale · "
                       f"{devices['unclassified']} unknown" if devices["total"] else "Set up a device to see recorded positions")
    incidents_total, incidents = preview(db, select(SecurityIncident.id, SecurityIncident.status, SecurityIncident.reported_at).where(
        SecurityIncident.farm_id.in_(farms), SecurityIncident.status.in_(OPEN_INCIDENTS)
    ).order_by(SecurityIncident.reported_at.desc(), SecurityIncident.id), 3)
    low_stock = int(db.scalar(select(func.count()).select_from(IlmsFeedStock).where(
        IlmsFeedStock.farm_id.in_(farms), IlmsFeedStock.balance <= IlmsFeedStock.reorder_level)) or 0)
    scope = "No active livestock farm is registered on this account." if farm_count == 0 else (
        f"All {farm_count} active livestock farm{'s' if farm_count != 1 else ''} on this account."
    )
    attention = []
    if low_stock:
        attention.append(Attention(id="feed", title="Feed stock is low", detail=f"{low_stock} stock line{'s' if low_stock != 1 else ''} at or below the reorder level", href="/workspace/records"))
    attention.extend(case_alert(row) for row in cases)
    attention.extend(incident_alert(row) for row in incidents)
    attention.sort(key=lambda item: not item.priority)
    return Summary(
        scope=scope + " Headcount counts an active individual once and a group by its unidentified animals.",
        period=PERIOD,
        metrics=[
            metric("livestock", "Livestock", head, " · ".join(species) or "Active animals and groups", "/workspace/livestock"),
            metric("income", "Recorded income", naira(income), "Received amounts on these farms, not a bank balance", "/workspace/finance"),
            metric("expense", "Expenses paid", naira(paid), "Payments recorded on these farms", "/workspace/finance"),
            metric("difference", "Difference", naira(income - paid), "Received less paid, not profit", "/workspace/finance"),
            metric("outstanding", "Outstanding", naira(outstanding), "Recorded income that is not yet received", "/workspace/finance"),
            metric("illness", "Illness reports", cases_total, "Open reports on this account", "/workspace/health"),
            metric("trackers", "Trackers", devices["total"], position_detail, "/workspace/tracking"),
            metric("incidents", "Security reports", incidents_total, "Open reports on every active livestock farm", "/workspace/tracking"),
            message_metric(db, actor),
        ],
        attention=attention,
        upcoming=record_preview(db, farms, upcoming=True), recent=record_preview(db, farms, upcoming=False),
        clear="No open illness reports, low feed stock, or open security reports.",
    )


def trade_summary(db: Session, actor: Actor) -> Summary:
    own = actor.role == "crop"
    if actor.role == "partner":
        membership = db.execute(select(members, organizations.c.status).join(
            organizations, organizations.c.id == members.c.organization_id
        ).where(members.c.user_id == actor.user_id, members.c.active.is_(True))).first()
        if membership is None or membership.status != "approved":
            return Summary(scope="No approved market organisation is linked to this account.", period=PERIOD, metrics=[
                metric("listings", "Eligible livestock", "", "Approved organisation membership is required", "/workspace/market", False),
                metric("requests", "Requests", "", "Request totals are hidden until membership is confirmed", "/workspace/market", False),
            ], attention=[], clear="Ask L-PRES to confirm your organisation and your access as its representative.")
    listing_filter = [listings.c.owner_id == actor.user_id, listings.c.status == "active"] if own else [
        listings.c.owner_id != actor.user_id, listings.c.resource == "livestock", listings.c.status == "active",
        listings.c.offered > listings.c.reserved + listings.c.completed,
    ]
    listing_count = int(db.scalar(select(func.count()).select_from(listings).where(*listing_filter)) or 0)
    waiting_total, waiting = preview(db, select(engagements.c.id, engagements.c.status, listings.c.title).join(
        listings, listings.c.id == engagements.c.listing_id
    ).where(
        engagements.c.status.in_(("requested", "accepted")),
        (listings.c.owner_id == actor.user_id) | (engagements.c.requester_id == actor.user_id),
    ).order_by(engagements.c.created_at.desc(), engagements.c.id))
    href = "/workspace/exchange" if own else "/workspace/market"
    return Summary(
        scope="Your own listings and exchange requests." if own else "Eligible livestock listings and your organisation's requests.",
        period=PERIOD,
        metrics=[
            metric("listings", "Your listings" if own else "Eligible livestock", listing_count,
                   "Active listings you published" if own else "Livestock currently offered to approved partners", href),
            metric("requests", "Requests", waiting_total, "Requested or accepted, across the full list", href),
            message_metric(db, actor),
        ],
        attention=[Attention(id=str(row.id), title=row.title, detail=row.status, href=f"{href}?request={row.id}") for row in waiting],
        clear="No exchange requests are waiting.",
    )


def extension_districts(actor: Actor) -> list[str]:
    # Worker lists are limited to the worker's own coverage. A separate staff
    # permission must not reveal extra assignments, support or field activity.
    return sorted(district for district in DISTRICTS if actor.covers(district))


def extension_summary(db: Session, actor: Actor) -> Summary:
    districts = extension_districts(actor)

    def zone(column):
        return column.in_(districts)
    assignments = int(db.scalar(select(func.count()).select_from(ExtensionAssignment).where(
        ExtensionAssignment.worker_id == actor.user_id, ExtensionAssignment.ended_at.is_(None),
        zone(ExtensionAssignment.district),
    )) or 0)
    requests_total, requests = preview(db, select(SupportRequest.id, SupportRequest.category, SupportRequest.status).where(
        support_scope(actor), SupportRequest.status.not_in(("resolved", "closed")),
    ).order_by(SupportRequest.created_at.desc(), SupportRequest.id))
    activities = int(db.scalar(select(func.count()).select_from(ExtensionActivity).where(
        ExtensionActivity.worker_id == actor.user_id, zone(ExtensionActivity.district)
    )) or 0)
    return Summary(
        scope="Assigned farmers in " + named([item for item in districts if item]) + ".",
        period=PERIOD,
        metrics=[
            metric("assignments", "Assigned farmers", assignments, "Active assignments in this scope", "/workspace/support"),
            metric("requests", "Open requests", requests_total, "Assigned requests still awaiting action", "/workspace/support"),
            metric("activities", "Field activities", activities, "Visits and follow-up recorded in this scope", "/workspace/field-activity"),
            message_metric(db, actor),
        ],
        attention=[Attention(id=str(row.id), title=row.category.replace("_", " "), detail=row.status.replace("_", " "), href=f"/workspace/support#request-{row.id}") for row in requests],
        clear="No assigned requests are waiting.",
    )


def coordinator_summary(db: Session, actor: Actor) -> Summary:
    districts = area_districts(actor, "extension")
    zone = ExtensionAssignment.district.in_(districts) if districts else ExtensionAssignment.id.is_(None)
    assignments = int(db.scalar(select(func.count()).select_from(ExtensionAssignment).where(
        ExtensionAssignment.ended_at.is_(None), zone)) or 0)
    requests_total, requests = preview(db, select(SupportRequest.id, SupportRequest.category, SupportRequest.status, SupportRequest.district).where(
        support_scope(actor), SupportRequest.status.not_in(("resolved", "closed")),
    ).order_by(SupportRequest.created_at.desc(), SupportRequest.id))
    activities = int(db.scalar(select(func.count()).select_from(ExtensionActivity).where(
        ExtensionActivity.district.in_(districts) if districts else ExtensionActivity.id.is_(None))) or 0)
    return Summary(
        scope="Extension work in " + named(districts) + ".",
        period=PERIOD,
        metrics=[
            metric("assignments", "Assigned farmers", assignments, "Active assignments in every authorized area", "/workspace/support"),
            metric("requests", "Open requests", requests_total, "Requests still awaiting action in authorized areas", "/workspace/support"),
            metric("activities", "Field activities", activities, "Recorded across every authorized area", "/workspace/field-activity"),
            message_metric(db, actor),
        ],
        attention=[Attention(id=str(row.id), title=row.category.replace("_", " "), detail=f"{row.district} · {row.status.replace('_', ' ')}", href=f"/workspace/support#request-{row.id}") for row in requests],
        clear="No support requests are waiting in the authorized areas.",
    )


def health_summary(db: Session, actor: Actor) -> Summary:
    districts = area_districts(actor, "health")
    cases_total, cases = open_cases(db, IllnessReport.district.in_(districts))
    advisories = int(db.scalar(select(func.count()).select_from(DiseaseAdvisory).where(
        DiseaseAdvisory.status == "published", DiseaseAdvisory.expires_at > datetime.now(timezone.utc),
        DiseaseAdvisory.district.in_(districts) if districts else DiseaseAdvisory.id.is_(None)
    )) or 0)
    return Summary(
        scope="Illness reports and warnings in " + named(districts) + ".",
        period=PERIOD,
        metrics=[
            metric("illness", "Open reports", cases_total, "Not resolved, in every authorized area", "/workspace/health"),
            metric("warnings", "Published warnings", advisories, "Warnings recorded in every authorized area", "/workspace/advisories"),
            message_metric(db, actor),
        ],
        attention=[case_alert(row, district=True) for row in cases],
        clear="No unresolved illness reports are in the authorized areas.",
    )


def supervisor_summary(db: Session, actor: Actor) -> Summary:
    districts = area_districts(actor, "registry")
    farms = select(IlmsFarm.id).where(IlmsFarm.district.in_(districts), IlmsFarm.active.is_(True)) if districts else select(IlmsFarm.id).where(IlmsFarm.id.is_(None))
    farm_count = int(db.scalar(select(func.count()).select_from(farms.subquery())) or 0)
    entries = int(db.scalar(select(func.count()).select_from(IlmsAnimal).where(IlmsAnimal.farm_id.in_(farms))) or 0)
    head, _species = headcount(db, farms)
    return Summary(
        scope="Registry totals for " + named(districts) + ". Livestock entries are records; headcount is the active herd.",
        period=PERIOD,
        metrics=[
            metric("farms", "Farms", farm_count, "Active farms in every authorized area", "/workspace/registry"),
            metric("entries", "Registry entries", entries, "Animal and group records, not headcount", "/workspace/registry"),
            metric("livestock", "Active headcount", head, "Individuals once, plus unidentified animals in groups", "/workspace/registry"),
            message_metric(db, actor),
        ],
        attention=[],
        clear="Open the registry for the farms in these areas.",
    )


def value_summary(db: Session, actor: Actor) -> Summary:
    districts = area_districts(actor, "trade")
    zone = listings.c.district.in_(districts) if districts else listings.c.id.is_(None)
    published = int(db.scalar(select(func.count()).select_from(listings).where(zone, listings.c.status != "draft")) or 0)
    waiting = int(db.scalar(select(func.count()).select_from(engagements.join(listings, listings.c.id == engagements.c.listing_id)).where(
        zone, engagements.c.status.in_(("requested", "accepted")))) or 0)
    return Summary(
        scope="Exchange and market activity in " + named(districts) + ".",
        period=PERIOD,
        metrics=[
            metric("listings", "Listings", published, "Every non-draft listing in the authorized areas", "/workspace/exchange"),
            metric("requests", "Open requests", waiting, "Requested or accepted in the authorized areas", "/workspace/exchange"),
            message_metric(db, actor),
        ],
        attention=[],
        clear="Open exchange for the requests in these areas.",
    )


def security_summary(db: Session, actor: Actor) -> Summary:
    districts = area_districts(actor, "security")
    granted = select(TrackingGrant.farm_id).where(TrackingGrant.officer_id == actor.user_id, TrackingGrant.revoked_at.is_(None))
    farms = select(IlmsFarm.id).where(IlmsFarm.id.in_(granted), IlmsFarm.district.in_(districts)) if districts else select(IlmsFarm.id).where(IlmsFarm.id.is_(None))
    farm_count = int(db.scalar(select(func.count()).select_from(farms.subquery())) or 0)
    devices = int(db.scalar(select(func.count()).select_from(TrackerDevice).where(TrackerDevice.farm_id.in_(farms))) or 0)
    incidents_total, incidents = preview(db, select(SecurityIncident.id, SecurityIncident.status, SecurityIncident.reported_at).where(
        SecurityIncident.farm_id.in_(farms), SecurityIncident.status.in_(OPEN_INCIDENTS)
    ).order_by(SecurityIncident.reported_at.desc(), SecurityIncident.id))
    return Summary(
        scope=f"Security figures cover {farm_count} assigned farm{'s' if farm_count != 1 else ''} in {named(districts)}. Farms without an assignment are excluded.",
        period=PERIOD,
        metrics=[
            metric("trackers", "Assigned trackers", devices, "Devices on every farm assigned to you", "/workspace/tracking"),
            metric("incidents", "Open reports", incidents_total, "Open reports on every assigned farm", "/workspace/tracking"),
            message_metric(db, actor),
        ],
        attention=[incident_alert(row) for row in incidents],
        clear="No open security reports are on the assigned farms.",
    )


def admin_summary(db: Session, actor: Actor) -> Summary:
    from app.ilms.identity import visible_districts
    account_districts = sorted(visible_districts(actor, "manage-accounts"))
    org_districts = sorted(visible_districts(actor, "manage-accounts") | visible_districts(actor, "manage-organizations"))
    if account_districts:
        accounts = int(db.scalar(select(func.count()).select_from(Profile).join(User, User.id == Profile.user_id).where(
            Profile.district.in_(account_districts))) or 0)
        account_metric = metric("accounts", "Accounts", accounts, "Accounts in " + named(account_districts), "/workspace/access")
    else:
        account_metric = metric("accounts", "Accounts", "", "Account management is not assigned", "/workspace/access", False)
    if org_districts:
        orgs = int(db.scalar(select(func.count()).select_from(organizations).where(organizations.c.district.in_(org_districts))) or 0)
        org_metric = metric("organisations", "Organisations", orgs, "Market organisations in " + named(org_districts), "/workspace/organizations")
    else:
        org_metric = metric("organisations", "Organisations", "", "Organisation review is not assigned", "/workspace/organizations", False)
    return Summary(
        scope="Administration stays inside assigned local government areas.",
        period=PERIOD,
        metrics=[account_metric, org_metric],
        attention=[],
        clear="This screen does not list every farmer record.",
    )


def build_summary(db: Session, actor: Actor) -> Summary:
    builders = {
        "farmer": farmer_summary, "crop": trade_summary, "partner": trade_summary,
        "extension": extension_summary, "coordinator": coordinator_summary,
        "health": health_summary, "supervisor": supervisor_summary, "value": value_summary,
        "security": security_summary, "admin": admin_summary,
    }
    summary = builders[actor.role](db, actor) if actor.role in builders else Summary(
        scope="No operational summary is assigned to this account.", period=PERIOD, metrics=[], attention=[], clear="")
    return summary


@router.get("/workspace/summary", response_model=Summary)
def workspace_summary(actor: Actor = Depends(get_actor), db: Session = Depends(get_db)) -> Summary:
    return build_summary(db, actor)
