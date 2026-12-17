"""District-scoped institutional aggregates, never raw case, GPS or financial data."""

from datetime import date, datetime, time, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.ilms.access import DISTRICTS, Actor, get_actor
from app.ilms.gps_models import SecurityIncident, TrackerDevice, TrackingGrant
from app.ilms.health.models import DiseaseAdvisory, ExtensionActivity, HealthCase, IllnessReport
from app.ilms.records_models import IlmsAnimal, IlmsFarm
from app.ilms.trade_models import engagements, listings

router = APIRouter(prefix="/institutional", tags=["ILMS institutional operations"])
Area = Literal["registry", "health", "extension", "trade", "security"]
ACCESS = {
    "registry": ("institutional-reports", {"supervisor"}),
    "health": ("review-health", {"supervisor", "health"}),
    "extension": ("manage-extension", {"supervisor", "coordinator"}),
    "trade": ("moderate-market", {"supervisor", "value"}),
    "security": ("review-incidents", {"security"}),
}


class Aggregate(BaseModel):
    area: Area
    district: str
    from_date: date | None
    through_date: date | None
    totals: dict[str, int]
    breakdowns: dict[str, dict[str, int]]


def authorize(actor: Actor, area: Area, district: str) -> None:
    permission, roles = ACCESS[area]
    if not actor.is_staff or not ((actor.role in roles and actor.covers(district)) or actor.can(permission, district)):
        raise HTTPException(403, "No permission to view this district report")


def count(db: Session, query) -> int:
    return int(db.scalar(select(func.count()).select_from(query.subquery())) or 0)


def grouped(db: Session, query, column) -> dict[str, int]:
    subset = query.with_only_columns(column.label("bucket")).subquery()
    return {str(key): int(value) for key, value in db.execute(select(subset.c.bucket, func.count()).group_by(subset.c.bucket))}


@router.get("/metrics", response_model=Aggregate)
def metrics(area: Area, district: str, from_date: date | None = None, through_date: date | None = None,
            actor: Actor = Depends(get_actor), db: Session = Depends(get_db)) -> Aggregate:
    if district not in DISTRICTS:
        raise HTTPException(422, "Select a supported district")
    authorize(actor, area, district)
    if (through_date is not None and through_date.year >= 9999) or (
        from_date is not None and through_date is not None and through_date < from_date
    ):
        raise HTTPException(422, "Invalid reporting dates")
    lower = datetime.combine(from_date, time.min, timezone.utc) if from_date else None
    upper = datetime.combine(through_date + timedelta(days=1), time.min, timezone.utc) if through_date else None

    def filtered(query, timestamp):
        if lower is not None:
            query = query.where(timestamp >= lower)
        if upper is not None:
            query = query.where(timestamp < upper)
        return query

    breakdowns = {}
    if area == "registry":
        farm_query = filtered(select(IlmsFarm.id).where(IlmsFarm.district == district), IlmsFarm.created_at)
        animal_query = filtered(select(IlmsAnimal.id).join(IlmsFarm, IlmsFarm.id == IlmsAnimal.farm_id)
                                .where(IlmsFarm.district == district), IlmsAnimal.created_at)
        totals = {"registeredFarms": count(db, farm_query), "registeredLivestockEntries": count(db, animal_query)}
        breakdowns = {"entriesBySpecies": grouped(db, animal_query, IlmsAnimal.species),
                      "entriesByStatus": grouped(db, animal_query, IlmsAnimal.status)}
    elif area == "health":
        reports = filtered(select(HealthCase.id).join(IllnessReport, IllnessReport.id == HealthCase.report_id)
                           .where(IllnessReport.district == district), IllnessReport.created_at)
        advisories = filtered(select(DiseaseAdvisory.id).where(DiseaseAdvisory.district == district,
                              DiseaseAdvisory.published_at.is_not(None)), DiseaseAdvisory.published_at)
        totals = {"reportedCases": count(db, reports), "publishedAdvisories": count(db, advisories)}
        breakdowns = {"casesByWorkflowStatus": grouped(db, reports, HealthCase.status)}
    elif area == "extension":
        activities = filtered(select(ExtensionActivity.id).where(ExtensionActivity.district == district), ExtensionActivity.created_at)
        totals = {"fieldActivities": count(db, activities)}
        breakdowns = {"activitiesByStatus": grouped(db, activities, ExtensionActivity.status)}
    elif area == "trade":
        published = filtered(select(listings.c.id).where(listings.c.district == district, listings.c.status != "draft"), listings.c.created_at)
        requests = filtered(select(engagements.c.id).join(listings, listings.c.id == engagements.c.listing_id)
                            .where(listings.c.district == district), engagements.c.created_at)
        totals = {"nonDraftListings": count(db, published), "engagements": count(db, requests)}
        breakdowns = {"listingsByResource": grouped(db, published, listings.c.resource),
                      "engagementsByStatus": grouped(db, requests, engagements.c.status)}
    else:
        # A district role never grants access to unassigned farms' device or incident counts.
        local_farms = select(IlmsFarm.id).join(TrackingGrant, TrackingGrant.farm_id == IlmsFarm.id).where(
            TrackingGrant.officer_id == actor.user_id, TrackingGrant.revoked_at.is_(None), IlmsFarm.district == district
        )
        devices = filtered(select(TrackerDevice.id).where(TrackerDevice.farm_id.in_(local_farms)), TrackerDevice.created_at)
        incidents = filtered(select(SecurityIncident.id).where(SecurityIncident.farm_id.in_(local_farms)), SecurityIncident.reported_at)
        totals = {"assignedDevices": count(db, devices), "assignedIncidents": count(db, incidents)}
        breakdowns = {"incidentsByWorkflowStatus": grouped(db, incidents, SecurityIncident.status)}
    return Aggregate(area=area, district=district, from_date=from_date, through_date=through_date,
                     totals=totals, breakdowns=breakdowns)
