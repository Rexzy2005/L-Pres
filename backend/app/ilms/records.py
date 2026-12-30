"""ILMS farm, livestock, finance, custody and report API."""

from datetime import date
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.ilms.access import DISTRICTS, Actor, get_actor
from app.ilms.identity_models import Profile
from app.ilms.records_access import animal_for_actor, farm_for_actor, farm_scope
from app.ilms.records_contracts import (
    AnimalCreate, AnimalOut, CorrectionCreate, CorrectionOut, EvidenceCreate, EvidenceOut, FarmCreate,
    FarmOut, FarmUpdate, FeedStockCreate, FeedStockOut, IdentifierOut, LedgerOut, ReceivingCodeOut,
    RecordCreate, RecordOut, ReportKind, ReportOut, SettlementCreate, SettlementOut, SpeciesOut,
    TransferDecision, TransferOffer, TransferOut,
)
from app.ilms.records_models import (
    IlmsAnimal, IlmsAnimalIdentifier, IlmsCustodyTransfer, IlmsFarm, IlmsFarmAssignment, IlmsFarmRecord,
    IlmsFeedStock, IlmsFinancialEntry, IlmsFinancialSettlement, IlmsRecordCorrection, IlmsSpecies,
)
from app.ilms.records_reports import export_csv, report
from app.ilms import records_service as service
from app.models.user import User
from app.shared.enums import AccountStatus

router = APIRouter(tags=["ILMS farm and livestock records"])
DB = Annotated[Session, Depends(get_db)]
Auth = Annotated[Actor, Depends(get_actor)]
Offset = Annotated[int,Query(ge=0, le=100_000)]
Limit = Annotated[int,Query(ge=1, le=200)]
EvidenceFilter = Literal["verified","reported"]
RegistryStatus = Literal["active","sold","deceased","transferred","lost","archived"]


def registry_role(actor):
    if actor.role not in {"farmer","extension","coordinator","health","supervisor"}:
        raise HTTPException(403, "Livestock registry is not available to this role.")


def record_role(actor):
    if actor.role not in {"farmer","extension","supervisor"}:
        raise HTTPException(403, "Farm activity is not available to this role.")


@router.get("/species", response_model=list[SpeciesOut])
def list_species(db: DB, actor: Auth):
    return db.scalars(select(IlmsSpecies).where(IlmsSpecies.active.is_(True)).order_by(IlmsSpecies.label)).all()


@router.post("/farms", response_model=FarmOut, status_code=201)
def add_farm(data: FarmCreate, db: DB, actor: Auth):
    if data.district not in DISTRICTS:
        raise HTTPException(422, "Choose a supported local government area.")
    f = service.create_farm(db, actor, data)
    db.commit()
    return f


@router.get("/farms", response_model=list[FarmOut])
def list_farms(db: DB, actor: Auth, district: str | None = None, offset: Offset = 0, limit: Limit = 50):
    if actor.role not in {"farmer","crop","extension","coordinator","supervisor","health"}:
        raise HTTPException(403, "Farm profiles are not available to this role.")
    query = select(IlmsFarm).where(farm_scope(db,actor))
    if district:
        query = query.where(IlmsFarm.district == district)
    return db.scalars(query.order_by(IlmsFarm.created_at.desc(),IlmsFarm.id).offset(offset).limit(limit)).all()


@router.get("/farms/{farm_id}", response_model=FarmOut)
def farm_detail(farm_id: UUID, db: DB, actor: Auth):
    if actor.role not in {"farmer","crop","extension","coordinator","supervisor","health"}:
        raise HTTPException(403, "Farm profiles are not available to this role.")
    return farm_for_actor(db, actor, farm_id)


@router.patch("/farms/{farm_id}", response_model=FarmOut)
def patch_farm(farm_id: UUID, data: FarmUpdate, db: DB, actor: Auth):
    f = service.update_farm(db, actor, farm_id, data)
    db.commit()
    return f


@router.put("/farms/{farm_id}/extension-assignments/{user_id}", status_code=204, response_class=Response)
def set_extension_assignment(farm_id: UUID, user_id: UUID, db: DB, actor: Auth, active: bool = True):
    f = farm_for_actor(db, actor, farm_id, lock=True)
    if actor.role != "coordinator" or not actor.can("manage-extension", f.district):
        raise HTTPException(403, "Extension assignment is not permitted in this district.")
    officer = db.scalar(select(Profile).join(User, User.id==Profile.user_id).where(
        Profile.user_id == user_id, Profile.role == "extension", Profile.district == f.district,
        User.status == AccountStatus.ACTIVE,
    ))
    if officer is None:
        raise HTTPException(404, "Eligible extension worker not found.")
    existing = db.get(IlmsFarmAssignment, (f.id,user_id), with_for_update=True)
    if existing:
        existing.active, existing.assigned_by = active, actor.user_id
    elif active:
        db.add(IlmsFarmAssignment(farm_id=f.id,user_id=user_id,assigned_by=actor.user_id,active=True))
    service.audit(db, actor, "farm.extension.assigned" if active else "farm.extension.unassigned", f.id, user_id)
    db.commit()
    return Response(status_code=204)


@router.post("/farms/{farm_id}/animals", response_model=AnimalOut, status_code=201)
def add_animal(farm_id: UUID, data: AnimalCreate, db: DB, actor: Auth):
    a = service.create_animal(db, actor, farm_id, data)
    db.commit()
    return a


@router.get("/animals", response_model=list[AnimalOut])
def list_animals(db: DB, actor: Auth, farm_id: UUID | None = None, district: str | None = None,
                 species: str | None = None, status: RegistryStatus | None = None,
                 search: Annotated[str | None,Query(max_length=100)] = None, offset: Offset = 0, limit: Limit = 50):
    registry_role(actor)
    farms = select(IlmsFarm.id).where(farm_scope(db,actor), IlmsFarm.farm_type == "livestock")
    if farm_id is not None:
        farm_for_actor(db, actor, farm_id)
        farms = farms.where(IlmsFarm.id == farm_id)
    if district:
        farms = farms.where(IlmsFarm.district == district)
    query = select(IlmsAnimal).where(IlmsAnimal.farm_id.in_(farms))
    if species:
        query = query.where(IlmsAnimal.species == species)
    if status:
        query = query.where(IlmsAnimal.status == status)
    if search:
        query = query.where(or_(
            IlmsAnimal.name.icontains(search, autoescape=True),
            IlmsAnimal.id.in_(select(IlmsAnimalIdentifier.animal_id).where(
                IlmsAnimalIdentifier.active.is_(True), IlmsAnimalIdentifier.value.icontains(search, autoescape=True))),
        ))
    return db.scalars(query.order_by(IlmsAnimal.created_at.desc(),IlmsAnimal.id).offset(offset).limit(limit)).all()


@router.get("/animals/{animal_id}", response_model=AnimalOut)
def animal_detail(animal_id: UUID, db: DB, actor: Auth):
    registry_role(actor)
    return animal_for_actor(db, actor, animal_id)


@router.get("/animals/{animal_id}/identifiers", response_model=list[IdentifierOut])
def animal_identifiers(animal_id: UUID, db: DB, actor: Auth):
    registry_role(actor)
    animal_for_actor(db, actor, animal_id)
    return db.scalars(select(IlmsAnimalIdentifier).where(IlmsAnimalIdentifier.animal_id == animal_id)
                      .order_by(IlmsAnimalIdentifier.created_at.desc(),IlmsAnimalIdentifier.id)).all()


@router.post("/farms/{farm_id}/feed-stock", response_model=FeedStockOut, status_code=201)
def add_stock(farm_id: UUID, data: FeedStockCreate, db: DB, actor: Auth):
    r = service.create_stock(db, actor, farm_id, data)
    db.commit()
    return r


@router.get("/farms/{farm_id}/feed-stock", response_model=list[FeedStockOut])
def list_stock(farm_id: UUID, db: DB, actor: Auth, offset: Offset = 0, limit: Limit = 50):
    record_role(actor)
    farm_for_actor(db,actor,farm_id)
    return db.scalars(select(IlmsFeedStock).where(IlmsFeedStock.farm_id == farm_id)
                      .order_by(IlmsFeedStock.name,IlmsFeedStock.id).offset(offset).limit(limit)).all()


@router.post("/farms/{farm_id}/records", response_model=RecordOut, status_code=201)
def add_record(farm_id: UUID, data: RecordCreate, db: DB, actor: Auth):
    r = service.create_record(db, actor, farm_id, data)
    db.commit()
    return r


def visible_records(db: Session, actor: Actor):
    """Share scope and activity restrictions between lists and reminder links."""
    record_role(actor)
    farms = select(IlmsFarm.id).where(farm_scope(db, actor))
    query = select(IlmsFarmRecord).where(IlmsFarmRecord.farm_id.in_(farms))
    if actor.role == "extension":
        query = query.where(IlmsFarmRecord.activity.not_in(("income", "expense", "sale", "acquisition", "feed_purchase")))
    return query


@router.get("/records/{record_id}", response_model=RecordOut)
def get_record(record_id: UUID, db: DB, actor: Auth):
    record = db.scalar(visible_records(db, actor).where(IlmsFarmRecord.id == record_id))
    if record is None:
        raise HTTPException(404, "Record not found.")
    return record


@router.get("/farms/{farm_id}/records", response_model=list[RecordOut])
def list_records(farm_id: UUID, db: DB, actor: Auth, animal_id: UUID | None = None,
                 activity: Annotated[str | None,Query(max_length=40)] = None, start: date | None = None, end: date | None = None,
                 offset: Offset = 0, limit: Limit = 50):
    query = visible_records(db, actor).where(IlmsFarmRecord.farm_id == farm_id)
    farm_for_actor(db,actor,farm_id)
    for clause in (
        IlmsFarmRecord.animal_id == animal_id if animal_id else None,
        IlmsFarmRecord.activity == activity if activity else None,
        IlmsFarmRecord.effective_on >= start if start else None,
        IlmsFarmRecord.effective_on <= end if end else None,
    ):
        if clause is not None:
            query = query.where(clause)
    return db.scalars(query.order_by(IlmsFarmRecord.effective_on.desc(),IlmsFarmRecord.created_at.desc(),IlmsFarmRecord.id)
                      .offset(offset).limit(limit)).all()


@router.post("/records/{record_id}/corrections", response_model=CorrectionOut, status_code=201)
def add_record_correction(record_id: UUID, data: CorrectionCreate, db: DB, actor: Auth):
    r = service.add_correction(db,actor,record_id,data)
    db.commit()
    return r


@router.get("/records/{record_id}/corrections", response_model=list[CorrectionOut])
def correction_history(record_id: UUID, db: DB, actor: Auth, offset: Offset = 0, limit: Limit = 50):
    if actor.role not in {"farmer","supervisor"}:
        raise HTTPException(403, "This role cannot view private correction history.")
    record = db.get(IlmsFarmRecord,record_id)
    if not record:
        raise HTTPException(404, "Record not found.")
    farm_for_actor(db,actor,record.farm_id)
    return db.scalars(select(IlmsRecordCorrection).where(IlmsRecordCorrection.record_id==record_id)
                      .order_by(IlmsRecordCorrection.created_at.desc(),IlmsRecordCorrection.id).offset(offset).limit(limit)).all()


def ledger_item(entry: IlmsFinancialEntry) -> LedgerOut:
    return LedgerOut(id=entry.id,record_id=entry.record_id,direction=entry.direction,amount=entry.amount,
                     settled=entry.settled,outstanding=entry.amount-entry.settled,
                     payment_status="paid" if entry.amount==entry.settled else "partial" if entry.settled else "outstanding")


@router.get("/farms/{farm_id}/finance", response_model=list[LedgerOut])
def financial_ledger(farm_id: UUID, db: DB, actor: Auth, direction: Literal["income","expense"] | None = None,
                     start: date | None = None, end: date | None = None, offset: Offset = 0, limit: Limit = 50):
    # Institutional financial reports are aggregate only; the private ledger is for its owner.
    farm = farm_for_actor(db,actor,farm_id)
    if actor.role != "farmer" or farm.owner_id != actor.user_id:
        raise HTTPException(403, "Only the farm owner can read its private ledger.")
    query = select(IlmsFinancialEntry).join(IlmsFarmRecord,IlmsFarmRecord.id==IlmsFinancialEntry.record_id)
    query = query.where(IlmsFinancialEntry.farm_id == farm_id)
    if direction:
        query = query.where(IlmsFinancialEntry.direction==direction)
    if start:
        query = query.where(IlmsFarmRecord.effective_on>=start)
    if end:
        query = query.where(IlmsFarmRecord.effective_on<=end)
    entries = db.scalars(query.order_by(IlmsFarmRecord.effective_on.desc(),IlmsFinancialEntry.id).offset(offset).limit(limit))
    return [ledger_item(x) for x in entries]


@router.get("/finance/{entry_id}/settlements", response_model=list[SettlementOut])
def list_settlements(entry_id: UUID, db: DB, actor: Auth, offset: Offset = 0, limit: Limit = 50):
    entry = db.get(IlmsFinancialEntry,entry_id)
    if not entry:
        raise HTTPException(404,"Transaction not found.")
    f = farm_for_actor(db,actor,entry.farm_id)
    if f.owner_id != actor.user_id or actor.role != "farmer":
        raise HTTPException(403,"Only the farm owner can read private settlements.")
    return db.scalars(select(IlmsFinancialSettlement).where(IlmsFinancialSettlement.entry_id==entry_id)
                      .order_by(IlmsFinancialSettlement.effective_on.desc(),IlmsFinancialSettlement.id).offset(offset).limit(limit)).all()


@router.post("/finance/{entry_id}/settlements", response_model=SettlementOut, status_code=201)
def record_settlement(entry_id: UUID, data: SettlementCreate, db: DB, actor: Auth):
    r = service.add_settlement(db,actor,entry_id,data)
    db.commit()
    return r


@router.post("/farms/{farm_id}/custody/receiving-code", response_model=ReceivingCodeOut, status_code=201)
def issue_receiving_code(farm_id: UUID, db: DB, actor: Auth, response: Response):
    value = service.receiving_code(db,actor,farm_id)
    db.commit()
    response.headers["Cache-Control"] = "no-store"
    return value


@router.get("/farms/{farm_id}/custody", response_model=list[TransferOut])
def list_custody(farm_id: UUID, db: DB, actor: Auth, offset: Offset = 0, limit: Limit = 50):
    f = farm_for_actor(db,actor,farm_id)
    if f.owner_id != actor.user_id or actor.role != "farmer":
        raise HTTPException(403,"Only authorized farm owners can read custody offers.")
    return db.scalars(select(IlmsCustodyTransfer).where(or_(IlmsCustodyTransfer.source_farm_id == farm_id,
                      IlmsCustodyTransfer.target_farm_id == farm_id)).order_by(IlmsCustodyTransfer.created_at.desc(),
                      IlmsCustodyTransfer.id).offset(offset).limit(limit)).all()


@router.post("/farms/{farm_id}/custody", response_model=TransferOut, status_code=201)
def add_offer(farm_id: UUID, data: TransferOffer, db: DB, actor: Auth):
    offer = service.offer_transfer(db,actor,farm_id,data)
    db.commit()
    return offer


@router.post("/custody/{transfer_id}/decision", response_model=TransferOut)
def transfer_decision(transfer_id: UUID, data: TransferDecision, db: DB, actor: Auth):
    offer = service.decide_transfer(db,actor,transfer_id,data.decision)
    db.commit()
    return offer


@router.post("/records/{record_id}/evidence", response_model=EvidenceOut, status_code=201)
def audit_record_evidence(record_id: UUID, data: EvidenceCreate, db: DB, actor: Auth):
    result = service.verify_evidence(db,actor,record_id,data)
    db.commit()
    return result


@router.get("/reports/{kind}", response_model=ReportOut)
def get_report(kind: ReportKind, db: DB, actor: Auth, farm_id: UUID | None = None, district: str | None = None,
               species: str | None = None, start: date | None = None, end: date | None = None,
               evidence: EvidenceFilter | None = None, offset: Offset = 0, limit: Limit = 50):
    return report(db,actor,kind,farm_id=farm_id,district=district,species=species,
                  start=start,end=end,evidence=evidence,offset=offset,limit=limit)


@router.get("/reports/{kind}/export")
def download_report(kind: ReportKind, db: DB, actor: Auth, farm_id: UUID | None = None, district: str | None = None,
                    species: str | None = None, start: date | None = None, end: date | None = None,
                    evidence: EvidenceFilter | None = None, offset: Offset = 0,
                    limit: Annotated[int,Query(ge=1,le=10_000)] = 2000):
    content = export_csv(db,actor,kind,farm_id=farm_id,district=district,species=species,start=start,
                         end=end,evidence=evidence,offset=offset,limit=limit)
    db.commit()
    return Response(content=content,media_type="text/csv",headers={"Cache-Control":"no-store",
                    "Content-Disposition":f'attachment; filename="ilms-{kind}.csv"'})
