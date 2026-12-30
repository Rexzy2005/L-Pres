"""Scoped report builders and safe, audited CSV output."""

import csv
import io
import re
from datetime import date
from decimal import Decimal
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import and_, case, func, select, tuple_
from sqlalchemy.orm import Session

from app.ilms.access import Actor
from app.ilms.records_access import farm_for_actor, farm_scope
from app.ilms.records_contracts import ReportKind, ReportOut, ReportRow
from app.ilms.records_models import (
    IlmsAnimal, IlmsFarm, IlmsFarmRecord, IlmsFeedStock, IlmsFinancialEntry,
    IlmsFinancialSettlement, IlmsRecordCorrection, IlmsRecordEvidence,
)
from app.ilms.records_service import HEALTH, STOCK_ACTIVITIES, audit

ACTIVITIES = {
    "population": {"acquired", "born", "birth", "mortality", "acquisition", "sale", "group_movement",
                   "inventory_correction", "custody_in", "custody_out", "confirmed_loss"},
    "health": HEALTH | {"mortality"},
    "feed": STOCK_ACTIVITIES,
    "production": {"production", "weight"},
}


def report(db: Session, actor: Actor, kind: ReportKind, *, farm_id: UUID | None = None, district: str | None = None,
           species: str | None = None, start: date | None = None, end: date | None = None,
           evidence: str | None = None, offset: int = 0, limit: int = 50) -> ReportOut:
    if start and end and end < start:
        raise HTTPException(422, "The end date must not precede the start date.")
    if farm_id is not None:
        farm = farm_for_actor(db, actor, farm_id)
        if actor.role != "farmer" or actor.user_id != farm.owner_id:
            raise HTTPException(403, "Only the farm owner can export individual farm reports; use the institutional aggregate.")
        if district is not None and district != farm.district:
            raise HTTPException(404, "Reporting scope not found.")
    elif actor.role != "supervisor":
        raise HTTPException(403, "Only an authorized institutional supervisor can view aggregate reports.")
    elif district is not None and not actor.can("institutional-reports", district):
        raise HTTPException(404, "Reporting scope not found.")
    filters = [farm_scope(db, actor)]
    if farm_id:
        filters.append(IlmsFarm.id == farm_id)
    else:
        districts = {actor.district} | set(actor.districts) | {d for p,d in actor.scoped_grants if p=="institutional-reports"}
        filters.append(IlmsFarm.district.in_(d for d in districts if d and actor.can("institutional-reports",d)))
    if district:
        filters.append(IlmsFarm.district == district)
    farms = select(IlmsFarm.id).where(*filters)

    R = IlmsFarmRecord
    F = IlmsFinancialEntry
    previous_correction = (select(IlmsRecordCorrection.id).where(IlmsRecordCorrection.record_id == R.id)
                           .order_by(IlmsRecordCorrection.created_at.desc(), IlmsRecordCorrection.id.desc())
                           .limit(1).correlate(R).scalar_subquery())
    verified_at = (select(func.max(IlmsRecordEvidence.created_at)).where(
        IlmsRecordEvidence.record_id == R.id, IlmsRecordEvidence.correction_id.is_not_distinct_from(previous_correction)
    ).correlate(R).scalar_subquery())
    settlement_at = (select(func.max(IlmsFinancialSettlement.created_at)).where(
        IlmsFinancialSettlement.entry_id == F.id
    ).correlate(F).scalar_subquery())
    verified = and_(verified_at.is_not(None), case(
        (settlement_at.is_(None), True), else_=settlement_at <= verified_at
    ))
    species_value = func.coalesce(IlmsAnimal.species, R.attributes["species"].astext)
    clauses = [R.farm_id.in_(farms)]
    if kind in ACTIVITIES:
        clauses.append(R.activity.in_(ACTIVITIES[kind]))
    if kind == "finance":
        clauses.append(F.id.is_not(None))
    if start:
        clauses.append(R.effective_on >= start)
    if end:
        clauses.append(R.effective_on <= end)
    if species:
        clauses.append(species_value == species)
    if evidence == "verified":
        clauses.append(verified)
    if evidence == "reported":
        clauses.append(~verified)
    base = select(
        R.id.label("record_id"), R.activity, R.effective_on, R.created_at, R.quantity, R.unit,
        species_value.label("species"), F.amount, F.settled, F.direction,
        case((verified, True), else_=False).label("verified"),
    ).outerjoin(IlmsAnimal, IlmsAnimal.id == R.animal_id).outerjoin(F, F.record_id == R.id).where(*clauses).subquery()
    # A supervisor exports one row per activity/species group, not per record.
    # Keep the count valid even when the requested page is empty.
    row_count = func.count() if farm_id is not None else func.count(tuple_(base.c.activity, base.c.species).distinct())
    count, verified_count, total_rows = db.execute(select(
        func.count(), func.coalesce(func.sum(case((base.c.verified, 1), else_=0)), 0), row_count,
    ).select_from(base)).one()
    metrics = {"records": count, "verified_records": verified_count, "reported_records": count - verified_count}
    if kind == "population" and not evidence:
        pop = select(IlmsAnimal.species, func.sum(case((IlmsAnimal.kind == "individual",1), else_=IlmsAnimal.unidentified_count)))
        pop = pop.where(IlmsAnimal.farm_id.in_(farms), IlmsAnimal.status == "active")
        if species:
            pop = pop.where(IlmsAnimal.species == species)
        metrics["current_active_by_species"] = dict(db.execute(pop.group_by(IlmsAnimal.species)).all())
        metrics["population_basis"] = "Current inventory snapshot; date filters apply to movement records only."
    if kind in {"feed","production"}:
        totals = db.execute(select(base.c.activity, base.c.unit, func.sum(base.c.quantity))
                            .where(base.c.unit.is_not(None)).group_by(base.c.activity,base.c.unit)).all()
        metrics["quantities_by_unit"] = [{"activity":a,"unit":u,"quantity":str(q)} for a,u,q in totals]
        if kind == "feed" and farm_id is not None and not evidence:
            stock = db.scalars(select(IlmsFeedStock).where(IlmsFeedStock.farm_id == farm_id).order_by(IlmsFeedStock.name)).all()
            metrics["current_feed_stock"] = [{"name":x.name,"unit":x.unit,"quantity":str(x.balance),"low_stock":x.balance<=x.reorder_level}
                                              for x in stock]
    if kind == "finance":
        values = db.execute(select(base.c.direction,func.sum(base.c.amount),func.sum(base.c.settled)).group_by(base.c.direction)).all()
        totals = {direction:(total or Decimal(0), paid or Decimal(0)) for direction,total,paid in values}
        income, received = totals.get("income",(Decimal(0),Decimal(0)))
        expense, paid = totals.get("expense",(Decimal(0),Decimal(0)))
        metrics.update(received=str(received), paid=str(paid), receivable=str(income-received), payable=str(expense-paid),
                       recorded_cash_net=str(received-paid), currency="NGN",
                       financial_basis="Recorded activity and current settlement, not a bank balance or audited profit.")
    if farm_id is not None:
        records = db.execute(select(base).order_by(base.c.effective_on.desc(),base.c.created_at.desc(),base.c.record_id)
                             .offset(offset).limit(limit)).mappings()
        rows = [ReportRow(**{k:v for k,v in r.items() if k not in {"verified","direction","created_at"}},
                          evidence="verified" if r["verified"] else "reported") for r in records]
    else:
        aggregate = db.execute(
            select(base.c.activity, base.c.species, func.count(), func.sum(case((base.c.verified,1),else_=0)))
            .group_by(base.c.activity, base.c.species).order_by(base.c.activity,base.c.species).offset(offset).limit(limit)
        )
        rows = [ReportRow(activity=a,species=s,reported_count=n-v,verified_count=v) for a,s,n,v in aggregate]
    return ReportOut(kind=kind, scope="farm" if farm_id else "institution", date_from=start, date_to=end,
                     total_records=count, total_rows=total_rows, records_offset=offset, records_limit=limit,
                     metrics=metrics, rows=rows)


def safe_cell(value):
    if not isinstance(value, str):
        return value
    if re.match(r"^[\t\r\n]", value) or re.match(r"^[\s\ufeff]*[=+\-@＝＋－＠]", value):
        return "'" + value
    return value


def export_csv(db: Session, actor: Actor, kind: ReportKind, **filters) -> str:
    result = report(db, actor, kind, **filters)
    audit(db, actor, "reports.csv.exported", filters.get("farm_id"), None, scope=result.scope, kind=kind,
          date_from=filters["start"].isoformat() if filters.get("start") else None,
          date_to=filters["end"].isoformat() if filters.get("end") else None,
          district=filters.get("district"), species=filters.get("species"), evidence=filters.get("evidence"),
          offset=result.records_offset, limit=result.records_limit)
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    def write(row):
        writer.writerow([safe_cell(x) for x in row])
    write(["Metric", "Value"])
    for key, val in result.metrics.items():
        if isinstance(val,list):
            for x in val:
                write([key, "; ".join(f"{k}: {v}" for k,v in x.items())])
        elif isinstance(val,dict):
            for k,v in val.items():
                write([key + ": " + k, v])
        else:
            write([key,val])
    write([])
    write(["Overall records",result.total_records,"Page start",result.records_offset,"Page limit",result.records_limit])
    if result.scope == "institution":
        write(["Activity","Species","Reported records","Verified records"])
        for r in result.rows:
            write([r.activity,r.species,r.reported_count,r.verified_count])
    else:
        write(["Record reference","Activity","Effective date","Species","Quantity","Unit","Amount (NGN)","Settled (NGN)","Evidence"])
        for r in result.rows:
            write([r.record_id,r.activity,r.effective_on,r.species,r.quantity,r.unit,r.amount,r.settled,r.evidence])
    return "\ufeff" + output.getvalue()
