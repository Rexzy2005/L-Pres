"""Public stock catalogue. It never grants access to the trade workspace."""
import re
from decimal import Decimal
from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import BaseModel
from sqlalchemy import case, func, or_, select
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.ilms.gps_blocks import UNRESOLVED
from app.ilms.gps_models import SecurityIncident
from app.ilms.records_models import IlmsAnimal
from app.ilms.trade_models import listings
from app.models.user import User
from app.shared.enums import AccountStatus

router = APIRouter(prefix="/public/marketplace", tags=["ILMS public catalogue"])
Resource = Literal["feed", "manure", "livestock"]
FALLBACKS = {"feed": "Animal feed", "manure": "Processed manure", "livestock": "Available livestock"}
CONTACT = re.compile(
    r"https?://|www\.|[\w.+-]+@[\w.-]+\.[a-z]{2,}|(?:\+?\d[ ().-]*){8,}"
    r"|[+-]?\d{1,3}\.\d{3,}\s*[,/]\s*[+-]?\d{1,3}\.\d{3,}",
    re.IGNORECASE,
)


class PublicProduct(BaseModel):
    id: UUID
    title: str
    resource: Resource
    unit: str
    available: Decimal
    asking_price: Decimal | None


class PublicCatalogue(BaseModel):
    items: list[PublicProduct]
    has_more: bool


def public_title(title: str, resource: str) -> str:
    return FALLBACKS[resource] if CONTACT.search(title) else title


def available_products():
    # No account, farm, location, media, or other free-form listing fields
    # are selected. Eligibility is evaluated before pagination.
    c = listings.c
    unallocated = c.offered - c.completed - c.reserved
    eligible_count = case((IlmsAnimal.kind == "individual", 1), else_=IlmsAnimal.unidentified_count)
    available = case((c.resource == "livestock", func.least(unallocated, eligible_count - c.reserved)),
                     else_=unallocated)
    blocked = select(SecurityIncident.id).where(
        SecurityIncident.animal_id == c.animal_id, SecurityIncident.status.in_(UNRESOLVED)
    ).exists()
    query = (
        select(c.id, c.title, c.resource, c.unit, c.asking_price, available.label("available"))
        .join(User, User.id == c.owner_id)
        .outerjoin(IlmsAnimal, IlmsAnimal.id == c.animal_id)
        .where(
            User.status == AccountStatus.ACTIVE, c.status == "active", c.catalogue_visible.is_(True),
            c.offered > c.completed + c.reserved,
            or_(c.resource != "livestock", (IlmsAnimal.status == "active") & (eligible_count > c.reserved) & ~blocked),
        )
    )
    return query


def project_product(row) -> PublicProduct:
    return PublicProduct(**{**row, "title": public_title(row["title"], row["resource"])})


@router.get("", response_model=PublicCatalogue)
def catalogue(response: Response, resource: Resource | None = None,
              limit: int = Query(default=18, ge=1, le=36),
              offset: int = Query(default=0, ge=0, le=3600),
              db: Session = Depends(get_db)) -> PublicCatalogue:
    c = listings.c
    query = available_products()
    if resource:
        query = query.where(c.resource == resource)
    rows = db.execute(query.order_by(c.created_at.desc(), c.id).offset(offset).limit(limit + 1)).mappings().all()
    result = [project_product(row) for row in rows[:limit]]
    response.headers["Cache-Control"] = "no-store"
    return PublicCatalogue(items=result, has_more=len(rows) > limit)


@router.get("/{listing_id}", response_model=PublicProduct)
def public_product(listing_id: UUID, response: Response, db: Session = Depends(get_db)) -> PublicProduct:
    row = db.execute(available_products().where(listings.c.id == listing_id)).mappings().first()
    if row is None:
        raise HTTPException(404, "Listing unavailable")
    response.headers["Cache-Control"] = "no-store"
    return project_product(row)
