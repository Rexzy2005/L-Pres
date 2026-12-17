"""Transactional farm application services. Callers own commit/rollback."""

import hashlib
import json
import secrets
from datetime import date, datetime, time, timedelta
from decimal import Decimal
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import and_, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.ilms.access import Actor
from app.ilms.records_access import animal_for_actor, farm_for_actor, farm_scope
from app.ilms.records_contracts import (
    AnimalCreate, CorrectionCreate, EvidenceCreate, FarmCreate, FarmUpdate, FeedStockCreate,
    RecordCreate, SettlementCreate, TransferOffer,
)
from app.ilms.records_models import (
    IlmsAnimal, IlmsAnimalIdentifier, IlmsCustodyCode, IlmsCustodyTransfer, IlmsFarm,
    IlmsFarmRecord, IlmsFeedStock, IlmsFinancialEntry, IlmsFinancialSettlement,
    IlmsRecordAudit, IlmsRecordCommand, IlmsRecordCorrection, IlmsRecordEvidence, IlmsSpecies, now,
)

ZERO = Decimal(0)
STOCK_ACTIVITIES = {"feeding", "feed_purchase", "feed_stock_opening", "feed_stock_loss"}
MOVEMENTS = {"birth", "mortality", "acquisition", "sale", "group_movement", "inventory_correction"}
HEALTH = {"illness", "vaccination", "treatment", "recovery"}
MONEY_DIRECTION = {
    "income": "income", "sale": "income", "expense": "expense", "acquisition": "expense",
    "feed_purchase": "expense", "treatment": "expense", "vaccination": "expense",
}


def when() -> date:
    return now().astimezone(ZoneInfo("Africa/Lagos")).date()


def fail(condition: bool, detail: str, status: int = 422):
    if condition:
        raise HTTPException(status, detail)


def audit(db, actor: Actor, event: str, farm_id: UUID | None = None, resource_id: UUID | None = None, **metadata):
    db.add(IlmsRecordAudit(actor_id=actor.user_id, event=event, farm_id=farm_id,
                           resource_id=resource_id, metadata_json=metadata))
    from app.ilms.access import audit as shared_audit
    shared_audit(db, actor, event, "farm_records", resource_id, context={"farm_id":str(farm_id) if farm_id else None, **metadata})


def receipt(db, actor, farm, action, data):
    raw = json.dumps([action, data.model_dump(mode="json", exclude={"idempotency_key"})],
                     sort_keys=True, separators=(",", ":")).encode()
    digest = hashlib.sha256(raw).hexdigest()
    before = db.get(IlmsRecordCommand, (farm.id, data.idempotency_key))
    if before:
        fail(before.actor_id != actor.user_id or before.digest != digest, "Idempotency key already used for another operation.", 409)
    return before, digest


def remember(db, actor, farm, data, digest, object_id):
    db.add(IlmsRecordCommand(farm_id=farm.id, key=data.idempotency_key, actor_id=actor.user_id,
                             digest=digest, resource_id=object_id))
    db.flush()


def posted_day(day):
    fail(day > when(), "Activity date cannot be in the future.")


def species(db: Session, code: str):
    found = db.get(IlmsSpecies, code)
    fail(found is None or not found.active, "Choose an approved species.")
    return found


def normalized(value: str) -> str:
    result = value.strip().casefold()
    fail(len(result) > 100, "Identifier is too long after normalization.")
    return result


def create_farm(db: Session, actor: Actor, payload: FarmCreate):
    fail(actor.role not in {"farmer", "crop"}, "Only farmers can register a farm.", 403)
    fail(not actor.covers(payload.district) if actor.district else False, "Farm is outside your assigned district.", 403)
    fail(actor.role == "crop" and bool(payload.species), "Crop accounts cannot manage livestock.")
    for code in payload.species:
        species(db, code)
    farm = IlmsFarm(owner_id=actor.user_id, name=payload.name, district=payload.district,
                    community=payload.community, farm_type="livestock" if actor.role == "farmer" else "crop",
                    preferences={"species": sorted(set(payload.species))})
    db.add(farm)
    db.flush()
    audit(db, actor, "farm.registered", farm.id, farm.id)
    return farm


def update_farm(db: Session, actor: Actor, farm_id: UUID, payload: FarmUpdate):
    farm = farm_for_actor(db, actor, farm_id, lock=True)
    fail(farm.owner_id != actor.user_id or not farm.active, "Only the active farm owner can edit this profile.", 403)
    fail(farm.farm_type == "crop" and bool(payload.species), "Crop accounts cannot manage livestock.")
    for code in payload.species or []:
        species(db, code)
    if payload.name is not None:
        farm.name = payload.name
    if payload.community is not None:
        farm.community = payload.community
    if payload.species is not None:
        farm.preferences = {**farm.preferences, "species": sorted(set(payload.species))}
    audit(db, actor, "farm.updated", farm.id, farm.id)
    return farm


def farm_animal(db, farm, animal_id, *, active=True):
    item = db.scalar(select(IlmsAnimal).where(IlmsAnimal.id == animal_id, IlmsAnimal.farm_id == farm.id).with_for_update())
    fail(item is None, "Animal not found on this farm.", 404)
    fail(active and item.status != "active", "This animal is no longer active.", 409)
    return item


def money(db, actor, record, direction, amount, paid):
    fail(paid < 0 or amount is not None and paid > amount or amount is None and paid != 0,
         "Amount exchanged cannot exceed the transaction value.")
    if amount is None or amount == 0:
        return
    fail(amount < 0 or direction not in {"income", "expense"}, "Invalid financial entry.")
    amount, paid = Decimal(amount), Decimal(paid)
    fail(amount != amount.quantize(Decimal(".01")) or paid != paid.quantize(Decimal(".01")), "Use at most two decimal places.")
    entry = IlmsFinancialEntry(farm_id=record.farm_id, record_id=record.id, direction=direction,
                               amount=amount, settled=paid)
    db.add(entry)
    if paid:
        db.flush()
        db.add(IlmsFinancialSettlement(entry_id=entry.id, actor_id=actor.user_id,
                                       effective_on=record.effective_on, amount=paid, reason="Recorded at transaction"))
    return entry


def record(db, actor, farm, *, activity, day, quantity=1, animal=None, target=None, stock=None, delta=0,
           unit=None, note=None, follow_up=None, attributes=None):
    result = IlmsFarmRecord(farm_id=farm.id, animal_id=animal.id if animal is not None else None,
                            target_animal_id=target.id if target is not None else None,
                            stock_id=stock.id if stock is not None else None, actor_id=actor.user_id,
                            activity=activity, effective_on=day, quantity=quantity, population_delta=delta,
                            unit=unit, note=note, follow_up_on=follow_up, attributes=attributes or {})
    db.add(result)
    db.flush()
    return result


def create_animal(db: Session, actor: Actor, farm_id: UUID, data: AnimalCreate):
    farm = farm_for_actor(db, actor, farm_id, write=True, lock=True)
    prior, digest = receipt(db, actor, farm, "animal.register", data)
    if prior:
        return db.get(IlmsAnimal, prior.resource_id)
    species(db, data.species)
    for day in (data.born_on, data.acquired_on):
        if day:
            posted_day(day)
    fail(data.born_on is not None and data.acquired_on is not None and data.acquired_on < data.born_on,
         "Acquisition cannot be before birth.")
    fail(data.kind == "individual" and data.count != 1, "Register a single identified animal at a time.")
    fail(data.kind == "individual" and data.sex == "mixed", "An individual cannot have mixed sex composition.")
    fail(bool(data.group_id) != bool(data.group_purpose) or (data.kind == "group" and bool(data.group_id)),
         "Specify a group and valid association purpose for an individual.")
    group = farm_animal(db, farm, data.group_id) if data.group_id else None
    identified = group is not None and data.group_purpose == "identify_existing"
    if group is not None:
        fail(group.kind != "group" or group.species != data.species, "Choose a group of the same species.")
    other_name = group.attributes.get("other_species") if group and data.species == "other" else data.other_species
    fail(data.species == "other" and not other_name, "Specify the approved livestock species.")
    fail(data.species == "other" and group is not None and data.other_species is not None
         and data.other_species.casefold() != other_name.casefold(), "Animal species must match the group.")
    if identified:
        fail(group.unidentified_count < 1, "No unidentified animals remain in this group.", 409)
        fail(data.cost is not None or data.paid != 0, "Identification is not a livestock acquisition.")
        group.unidentified_count -= 1
    attrs = data.model_dump(mode="json", include={"breed", "sex", "born_on", "acquired_on", "weight_kg", "purpose", "notes", "other_species"}, exclude_none=True)
    if data.species == "other":
        attrs["other_species"] = other_name
    item = IlmsAnimal(farm_id=farm.id, species=data.species, name=data.name, kind=data.kind, status="active",
                      group_id=group.id if group else None, unidentified_count=data.count if data.kind == "group" else 0, attributes=attrs)
    db.add(item)
    db.flush()
    if data.identifier:
        issuer = data.issuer or "Farm ear tag"
        try:
            with db.begin_nested():
                db.add(IlmsAnimalIdentifier(animal_id=item.id, issuer=issuer, value=data.identifier,
                                             issuer_normalized=normalized(issuer), value_normalized=normalized(data.identifier)))
                db.flush()
        except IntegrityError as exc:
            raise HTTPException(409, "That animal identifier is already in use.") from exc
    rec = record(db, actor, farm, activity="identification" if identified else data.acquisition_source,
                 day=data.acquired_on or when(), animal=item, quantity=data.count, delta=0 if identified else data.count, unit="head")
    money(db, actor, rec, "expense", data.cost, data.paid)
    remember(db, actor, farm, data, digest, item.id)
    audit(db, actor, "livestock.identified" if identified else "livestock.registered", farm.id, item.id)
    db.flush()
    return item


def create_stock(db: Session, actor: Actor, farm_id: UUID, data: FeedStockCreate):
    farm = farm_for_actor(db, actor, farm_id, write=True, lock=True)
    prior, digest = receipt(db, actor, farm, "stock.create", data)
    if prior:
        return db.get(IlmsFeedStock, prior.resource_id)
    norm = data.name.casefold()
    fail(len(norm) > 120, "Feed name is too long.")
    duplicate = db.scalar(select(IlmsFeedStock.id).where(IlmsFeedStock.farm_id == farm.id,
               IlmsFeedStock.name_normalized == norm, IlmsFeedStock.unit == data.unit))
    fail(duplicate is not None, "A feed item with this name and unit already exists.", 409)
    item = IlmsFeedStock(farm_id=farm.id, name=data.name, name_normalized=norm, unit=data.unit,
                         balance=ZERO, reorder_level=data.reorder_level)
    db.add(item)
    db.flush()
    remember(db, actor, farm, data, digest, item.id)
    audit(db, actor, "feed.stock.registered", farm.id, item.id)
    return item


def quantity_available(animal):
    return (1 if animal.kind == "individual" else animal.unidentified_count) if animal.status == "active" else 0


def reconcile(db, animal):
    from app.ilms.trade import reconcile_animal_listings
    reconcile_animal_listings(db, animal.id, quantity_available(animal))


def status_exit(db, animal, status):
    from app.ilms.gps_blocks import close_animal_pairing
    animal.status = status
    close_animal_pairing(db, animal.id)


def ensure_available(db, animal, n):
    from app.ilms.gps_blocks import blocks_sale
    fail(blocks_sale(db, animal.id), "Open security incident prevents the sale or transfer.", 409)
    fail(not 0 < n <= quantity_available(animal), "Quantity exceeds eligible livestock.", 409)


def complete_sale(db: Session, actor: Actor, animal_id: UUID, quantity: int, amount: Decimal | None, paid: Decimal | None,
                  *, note: str = "", reconcile_market: bool = True, effective_on: date | None = None) -> IlmsFarmRecord:
    animal = animal_for_actor(db, actor, animal_id, write=True, lock=True)
    farm = db.get(IlmsFarm, animal.farm_id)
    ensure_available(db, animal, quantity)
    day = effective_on or when()
    posted_day(day)
    if animal.kind == "individual":
        status_exit(db, animal, "sold")
    else:
        animal.unidentified_count -= quantity
    rec = record(db, actor, farm, activity="sale", day=day, animal=animal, quantity=quantity,
                 delta=-quantity, unit="head", note=note[:500] or None)
    money(db, actor, rec, "income", amount, paid if paid is not None else ZERO)
    if reconcile_market:
        reconcile(db, animal)
    audit(db, actor, "livestock.sale.recorded", farm.id, rec.id)
    db.flush()
    return rec


def create_record(db: Session, actor: Actor, farm_id: UUID, data: RecordCreate):
    farm = farm_for_actor(db, actor, farm_id, write=actor.role != "extension", lock=True)
    if actor.role == "extension":
        fail(farm.farm_type != "livestock" or not farm.active or data.activity not in HEALTH | {"production","weight"}
             or data.amount is not None or data.paid != 0, "This operation cannot be recorded on behalf of the farmer.", 403)
        fail(not data.consent_reference, "Record the farmer authorization or consent reference for assisted activity.")
    else:
        fail(data.consent_reference is not None, "Consent references are for officer-assisted records.")
    prior, digest = receipt(db, actor, farm, "record.create", data)
    if prior:
        return db.get(IlmsFarmRecord, prior.resource_id)
    posted_day(data.effective_on)
    if data.follow_up_on:
        fail(data.activity != "vaccination" or data.follow_up_on < data.effective_on, "Invalid vaccination follow-up date.")
    if data.species is not None:
        species(db, data.species)
    animal = farm_animal(db, farm, data.animal_id) if data.animal_id else None
    activity = data.activity
    fail(activity in HEALTH | MOVEMENTS | {"breeding","production","weight"} and animal is None, "Choose livestock for this activity.")
    fail(data.species is not None and animal is not None and animal.species != data.species,
         "Record species must match the referenced livestock.")
    fail(data.stock_id is not None and activity not in STOCK_ACTIVITIES, "This activity does not change feed stock.")
    fail(data.target_animal_id is not None and activity != "group_movement", "This activity does not move livestock.")
    fail(data.amount is not None and activity not in MONEY_DIRECTION, "This activity has no financial component.")
    fail(activity in {"income","expense"} and data.amount is None, "Enter a transaction value.")
    if activity in MOVEMENTS:
        fail(data.quantity != data.quantity.to_integral_value(), "Livestock quantity must be a whole number.")
    qty = int(data.quantity) if activity in MOVEMENTS else data.quantity
    unit, stock, target, delta = data.unit, None, None, 0
    if activity == "sale":
        fail(data.completed is not True, "Only completed sales can be recorded.")
        rec = complete_sale(db, actor, animal.id, qty, data.amount, data.paid, note=data.note or "", effective_on=data.effective_on)
        remember(db, actor, farm, data, digest, rec.id)
        return rec
    if activity in MOVEMENTS:
        unit = "head"
    if activity in {"birth","acquisition"}:
        fail(animal.kind != "group", "Register a new animal for an individual acquisition or birth.")
        animal.unidentified_count += qty
        delta = qty
    elif activity == "mortality":
        fail(qty > quantity_available(animal), "Quantity exceeds active livestock.", 409)
        delta = -qty
        if animal.kind == "individual":
            status_exit(db, animal, "deceased")
        else:
            animal.unidentified_count -= qty
        reconcile(db, animal)
    elif activity == "inventory_correction":
        fail(animal.kind != "group" or not data.adjustment or not data.note, "Group corrections require a direction and reason.")
        delta = qty if data.adjustment == "add" else -qty
        fail(animal.unidentified_count + delta < 0, "Correction would leave a negative population.", 409)
        animal.unidentified_count += delta
        reconcile(db, animal)
    elif activity == "group_movement":
        fail(data.target_animal_id is None, "Choose a target group.")
        target = farm_animal(db, farm, data.target_animal_id)
        fail(target.id == animal.id or target.kind != "group" or target.species != animal.species,
             "Choose a different group of the same species.")
        if animal.kind == "individual":
            fail(qty != 1 or target.id == animal.group_id, "Choose a new group for this individual.")
            animal.group_id = target.id
        else:
            fail(qty > animal.unidentified_count, "Insufficient unidentified group livestock.", 409)
            animal.unidentified_count -= qty
            target.unidentified_count += qty
            reconcile(db, animal)
    elif activity in STOCK_ACTIVITIES:
        if data.stock_id:
            stock = db.scalar(select(IlmsFeedStock).where(IlmsFeedStock.id == data.stock_id,
                              IlmsFeedStock.farm_id == farm.id).with_for_update())
            fail(stock is None, "Feed stock not found.", 404)
            unit = stock.unit
            change = -data.quantity if activity in {"feeding","feed_stock_loss"} else data.quantity
            fail(stock.balance + change < 0, "Not enough feed stock.", 409)
            stock.balance += change
        else:
            fail(activity != "feeding", "Choose a managed inventory item for this activity.")
    elif activity == "production":
        approved = species(db, animal.species).production_units
        product = (data.product or "").casefold()
        fail(product not in approved and not (product == "other" and data.unit),
             "Choose a production type allowed for this species.")
        unit = approved.get(product, data.unit)
    elif activity == "weight":
        fail(animal.kind != "individual", "Weight observations must identify an individual animal.")
        unit = "kg"
    fail(activity == "illness" and not data.note, "Describe the observation.")
    attrs = {"species": animal.species if animal else data.species, "product": data.product}
    if actor.role == "extension":
        attrs["authorization_reference"] = data.consent_reference
    rec = record(db, actor, farm, activity=activity, day=data.effective_on, animal=animal, target=target,
                 stock=stock, quantity=qty, delta=delta, unit=unit, note=data.note, follow_up=data.follow_up_on,
                 attributes={k:v for k,v in attrs.items() if v is not None})
    money(db, actor, rec, MONEY_DIRECTION.get(activity), data.amount, data.paid)
    remember(db, actor, farm, data, digest, rec.id)
    audit(db, actor, "farm.activity.recorded", farm.id, rec.id, activity=activity)
    db.flush()
    if activity == "vaccination" and data.follow_up_on and data.follow_up_on >= when() and animal.status == "active":
        from app.ilms.comms.notifications import notify
        available = datetime.combine(max(when(), data.follow_up_on - timedelta(days=7)),
                                     time.min, ZoneInfo("Africa/Lagos"))
        notify(db, farm.owner_id, "vaccination-reminder", "Vaccination follow-up",
               f"A farm record has a follow-up scheduled for {data.follow_up_on.isoformat()}.",
               resource_type="farm_record", resource_id=rec.id,
               event_key=f"vaccination:{rec.id}:{data.follow_up_on}", available_at=available)
    return rec


def add_correction(db: Session, actor: Actor, record_id: UUID, data: CorrectionCreate):
    rec = db.get(IlmsFarmRecord, record_id)
    fail(rec is None, "Record not found.", 404)
    farm = farm_for_actor(db, actor, rec.farm_id, write=True, lock=True)
    prior, digest = receipt(db, actor, farm, "record.correct:" + str(record_id), data)
    if prior:
        return db.get(IlmsRecordCorrection, prior.resource_id)
    change = IlmsRecordCorrection(record_id=record_id, actor_id=actor.user_id, note=data.note, reason=data.reason)
    db.add(change)
    db.flush()
    remember(db, actor, farm, data, digest, change.id)
    audit(db, actor, "farm.activity.corrected", farm.id, rec.id)
    return change


def add_settlement(db: Session, actor: Actor, entry_id: UUID, data: SettlementCreate):
    entry = db.get(IlmsFinancialEntry, entry_id)
    fail(entry is None, "Transaction not found.", 404)
    farm = farm_for_actor(db, actor, entry.farm_id, write=True, lock=True)
    prior, digest = receipt(db, actor, farm, "finance.settle:" + str(entry_id), data)
    if prior:
        return db.get(IlmsFinancialSettlement, prior.resource_id)
    entry = db.scalar(select(IlmsFinancialEntry).where(IlmsFinancialEntry.id == entry_id).execution_options(populate_existing=True).with_for_update())
    rec = db.get(IlmsFarmRecord, entry.record_id)
    posted_day(data.effective_on)
    fail(data.effective_on < rec.effective_on, "A payment cannot be recorded before the transaction date.")
    delta = -data.amount if data.correction else data.amount
    fail(not 0 <= entry.settled + delta <= entry.amount, "Correction or settlement exceeds recorded amounts.", 409)
    entry.settled += delta
    payment = IlmsFinancialSettlement(entry_id=entry.id, actor_id=actor.user_id, effective_on=data.effective_on,
                                      amount=delta, reason=data.reason)
    db.add(payment)
    db.flush()
    remember(db, actor, farm, data, digest, payment.id)
    audit(db, actor, "finance.settlement.corrected" if data.correction else "finance.settlement.recorded", farm.id, entry.id)
    return payment


def receiving_code(db, actor, farm_id):
    farm = farm_for_actor(db, actor, farm_id, write=True, lock=True)
    code = secrets.token_hex(10)
    digest = hashlib.sha256(code.encode()).hexdigest()
    expires = now() + timedelta(hours=24)
    row = db.get(IlmsCustodyCode, farm.id, with_for_update=True)
    if row:
        row.digest, row.expires_at = digest, expires
    else:
        db.add(IlmsCustodyCode(farm_id=farm.id, digest=digest, expires_at=expires))
    audit(db, actor, "custody.receiving_code.issued", farm.id)
    # SessionLocal disables autoflush. Make new and rotated codes visible to
    # the same transaction without transferring commit ownership to this helper.
    db.flush()
    return {"code": code, "expires_at": expires}


def lock_farms(db, *ids):
    result = db.scalars(select(IlmsFarm).where(IlmsFarm.id.in_(ids)).order_by(IlmsFarm.id).with_for_update()).all()
    return {f.id:f for f in result}


def offer_transfer(db, actor, farm_id, data: TransferOffer):
    source = farm_for_actor(db, actor, farm_id, write=True)
    prior, _ = receipt(db, actor, source, "custody.offer", data)
    if prior:
        return db.get(IlmsCustodyTransfer, prior.resource_id)
    digest = hashlib.sha256(data.receiving_code.lower().encode()).hexdigest()
    target_id = db.scalar(select(IlmsCustodyCode.farm_id).where(IlmsCustodyCode.digest == digest))
    if target_id is None:
        # A parallel identical offer can consume the code between the initial read and lookup.
        farm = farm_for_actor(db, actor, farm_id, write=True, lock=True)
        replay, _ = receipt(db, actor, farm, "custody.offer", data)
        if replay:
            return db.get(IlmsCustodyTransfer, replay.resource_id)
        raise HTTPException(404, "Receiving code not found or expired.")
    fail(target_id == farm_id, "Choose a different receiving farm.")
    farms = lock_farms(db, farm_id, target_id)
    source = farms[farm_id]
    prior, command_digest = receipt(db, actor, source, "custody.offer", data)
    if prior:
        return db.get(IlmsCustodyTransfer, prior.resource_id)
    target = farms.get(target_id)
    code_row = db.get(IlmsCustodyCode, target_id, with_for_update=True)
    fail(code_row is None or code_row.digest != digest or code_row.expires_at <= now()
         or target is None or not target.active or target.farm_type != "livestock", "Receiving code not found or expired.", 404)
    animal = farm_animal(db, source, data.animal_id)
    ensure_available(db, animal, data.quantity)
    pending = db.scalar(select(IlmsCustodyTransfer.id).where(IlmsCustodyTransfer.animal_id == animal.id,
                         IlmsCustodyTransfer.status == "pending"))
    fail(pending is not None, "A transfer for this livestock is already pending.", 409)
    offer = IlmsCustodyTransfer(source_farm_id=source.id, target_farm_id=target.id, animal_id=animal.id,
                                actor_id=actor.user_id, quantity=data.quantity, status="pending")
    db.add(offer)
    db.delete(code_row)
    db.flush()
    remember(db, actor, source, data, command_digest, offer.id)
    audit(db, actor, "custody.offered", source.id, offer.id)
    return offer


def decide_transfer(db, actor, transfer_id, decision):
    initial = db.get(IlmsCustodyTransfer, transfer_id)
    fail(initial is None or actor.role != "farmer", "Transfer not found.", 404)
    ids = lock_farms(db, initial.source_farm_id, initial.target_farm_id)
    transfer = db.scalar(select(IlmsCustodyTransfer).where(IlmsCustodyTransfer.id == transfer_id).execution_options(populate_existing=True).with_for_update())
    source, target = ids[transfer.source_farm_id], ids[transfer.target_farm_id]
    owner = source.owner_id if decision == "cancel" else target.owner_id
    fail(actor.user_id != owner, "Transfer not found.", 404)
    result = {"accept":"accepted","decline":"declined","cancel":"cancelled"}[decision]
    if transfer.status == result:
        return transfer
    fail(transfer.status != "pending", "Transfer has already been decided.", 409)
    if decision == "accept":
        fail(not source.active or not target.active, "Both farms must be active.", 409)
        original = farm_animal(db, source, transfer.animal_id)
        ensure_available(db, original, transfer.quantity)
        received = IlmsAnimal(farm_id=target.id, species=original.species, name=original.name, kind=original.kind,
                              status="active", unidentified_count=transfer.quantity if original.kind == "group" else 0,
                              attributes={k:v for k,v in original.attributes.items() if k in {"breed","sex","born_on","weight_kg","purpose","other_species"}})
        db.add(received)
        db.flush()
        if original.kind == "individual":
            status_exit(db, original, "transferred")
            active_ids = db.scalars(select(IlmsAnimalIdentifier).where(IlmsAnimalIdentifier.animal_id == original.id,
                                     IlmsAnimalIdentifier.active.is_(True)).with_for_update()).all()
            for ident in active_ids:
                ident.active = False
            db.flush()
            for ident in active_ids:
                db.add(IlmsAnimalIdentifier(animal_id=received.id, issuer=ident.issuer, value=ident.value,
                           issuer_normalized=ident.issuer_normalized, value_normalized=ident.value_normalized))
        else:
            original.unidentified_count -= transfer.quantity
        transfer.received_animal_id = received.id
        record(db, actor, source, activity="custody_out", day=when(), animal=original, quantity=transfer.quantity,
               delta=-transfer.quantity, unit="head", attributes={"transfer_id":str(transfer.id)})
        record(db, actor, target, activity="custody_in", day=when(), animal=received, quantity=transfer.quantity,
               delta=transfer.quantity, unit="head", attributes={"transfer_id":str(transfer.id)})
        reconcile(db, original)
    transfer.status, transfer.decided_by, transfer.decided_at = result, actor.user_id, now()
    audit(db, actor, "custody." + result, target.id if decision != "cancel" else source.id, transfer.id)
    db.flush()
    return transfer


def verify_evidence(db, actor, record_id, data: EvidenceCreate):
    fail(actor.role != "supervisor", "Only an institutional reviewer can verify records.", 403)
    rec = db.get(IlmsFarmRecord, record_id)
    fail(rec is None, "Record not found.", 404)
    farm = farm_for_actor(db, actor, rec.farm_id, lock=True)
    fail(not actor.can("verify-farmers", farm.district), "Record verification outside your district.", 403)
    prior, digest = receipt(db, actor, farm, "report.verify:" + str(record_id), data)
    if prior:
        return db.get(IlmsRecordEvidence, prior.resource_id)
    correction = db.scalar(select(IlmsRecordCorrection.id).where(IlmsRecordCorrection.record_id == rec.id)
                           .order_by(IlmsRecordCorrection.created_at.desc(), IlmsRecordCorrection.id.desc()).limit(1))
    evidence = IlmsRecordEvidence(record_id=rec.id, reviewer_id=actor.user_id, reference=data.reference, correction_id=correction)
    db.add(evidence)
    db.flush()
    remember(db, actor, farm, data, digest, evidence.id)
    audit(db, actor, "farm.evidence.verified", farm.id, rec.id)
    return evidence
