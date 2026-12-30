from dataclasses import dataclass
from decimal import Decimal
from uuid import uuid4

import pytest
from fastapi import HTTPException
from sqlalchemy import select

from app.ilms.access import Actor
from app.ilms.records_access import animal_for_actor
from app.ilms.records_contracts import (
    AnimalCreate, CorrectionCreate, EvidenceCreate, FarmCreate, FeedStockCreate,
    RecordCreate, SettlementCreate, TransferOffer,
)
from app.ilms.records_models import (
    IlmsAnimal, IlmsAnimalIdentifier, IlmsFarmAssignment, IlmsFarmRecord, IlmsFinancialEntry, IlmsRecordAudit, IlmsSpecies,
)
from app.ilms.records_reports import export_csv, report, safe_cell
from app.ilms.records_service import (
    add_correction, add_settlement, create_animal, create_farm, create_record, create_stock,
    decide_transfer, offer_transfer, receiving_code, verify_evidence, when,
)
from app.models.user import User
from app.shared.enums import UserRole


@dataclass
class Accounts:
    farmer: Actor
    recipient: Actor
    supervisor: Actor
    extension: Actor


@pytest.fixture
def accounts(db_session):
    for code, label, products in [("cattle","Cattle",{"milk":"litres"}), ("poultry","Poultry",{"eggs":"eggs"}),
                                     ("goats","Goats",{"milk":"litres"})]:
        if not db_session.get(IlmsSpecies,code):
            db_session.add(IlmsSpecies(code=code,label=label,production_units=products))
    actors = []
    for index, (role,district) in enumerate([("farmer","Bassa"),("farmer","Jos South"),("supervisor","Bassa"),("extension","Bassa")]):
        user = User(id=uuid4(),full_name=f"Synthetic Test {index}",phone=f"08000000{index:03d}",
                    hashed_password="not-used-by-record-service-tests",role=UserRole.FARMER)
        db_session.add(user)
        actors.append(Actor(user.id,role,district))
    db_session.commit()
    return Accounts(*actors)


def farm(db, actor):
    return create_farm(db,actor,FarmCreate(name="Synthetic Farm",district=actor.district,community="Review fixture",
                                          species=["cattle","goats"]))


def register(db, actor, f, key, **kwargs):
    return create_animal(db,actor,f.id,AnimalCreate(name="Test herd",species="cattle",idempotency_key=key,**kwargs))


def test_group_identification_preserves_headcount_and_is_idempotent(db_session, accounts):
    db = db_session
    owner = accounts.farmer
    f = farm(db,owner)
    group = register(db,owner,f,"group-test",kind="group",count=5)
    animal = register(db,owner,f,"identify-test",kind="individual",group_id=group.id,group_purpose="identify_existing")
    same = register(db,owner,f,"identify-test",kind="individual",group_id=group.id,group_purpose="identify_existing")
    assert same.id == animal.id
    db.commit()
    assert db.get(IlmsAnimal,group.id).unidentified_count == 4
    result = report(db,owner,"population",farm_id=f.id)
    assert result.metrics["current_active_by_species"] == {"cattle":5}
    with pytest.raises(HTTPException) as other:
        animal_for_actor(db,accounts.recipient,animal.id)
    assert other.value.status_code == 404


def test_stock_and_financial_settlements_have_one_atomic_source(db_session, accounts):
    db = db_session
    owner=accounts.farmer
    f=farm(db,owner)
    item=register(db,owner,f,"individual-stock",kind="individual",identifier="Cattle test 123")
    stock=create_stock(db,owner,f.id,FeedStockCreate(name="Synthetic feed",unit="kg",idempotency_key="stock-new-1"))
    create_record(db,owner,f.id,RecordCreate(activity="feed_purchase",stock_id=stock.id,
        quantity=Decimal("5.125"),amount=Decimal("100.99"),paid=Decimal("30.03"),effective_on=when(),idempotency_key="feed-buy-1"))
    create_record(db,owner,f.id,RecordCreate(activity="feeding",animal_id=item.id,stock_id=stock.id,
        quantity=Decimal("1.125"),effective_on=when(),idempotency_key="feed-use-1"))
    db.commit()
    assert stock.balance==Decimal("4.000")
    with pytest.raises(HTTPException):
        create_record(db,owner,f.id,RecordCreate(activity="feeding",animal_id=item.id,stock_id=stock.id,
            quantity=Decimal("4.001"),effective_on=when(),idempotency_key="feed-use-invalid"))
    db.rollback()
    assert stock.balance==Decimal("4.000")
    entry=db.scalar(select(IlmsFinancialEntry).where(IlmsFinancialEntry.farm_id==f.id))
    request=SettlementCreate(amount=Decimal("70.96"),effective_on=when(),reason="Recorded final payment",
                             idempotency_key="settlement-one")
    once=add_settlement(db,owner,entry.id,request)
    again=add_settlement(db,owner,entry.id,request)
    db.commit()
    assert once.id==again.id
    assert entry.settled==entry.amount==Decimal("100.99")
    result=report(db,owner,"finance",farm_id=f.id)
    assert result.metrics["received"]=="0"
    assert result.metrics["paid"]=="100.99"
    assert result.metrics["payable"]=="0.00"


def test_recipient_accepts_once_and_sender_cannot_approve(db_session, accounts):
    db=db_session
    f=farm(db,accounts.farmer)
    recipient=farm(db,accounts.recipient)
    a=register(db,accounts.farmer,f,"transfer-animal",kind="individual",identifier="Transfer-tag")
    code=receiving_code(db,accounts.recipient,recipient.id)["code"]
    request=TransferOffer(animal_id=a.id,receiving_code=code,idempotency_key="transfer-offer")
    offer=offer_transfer(db,accounts.farmer,f.id,request)
    db.commit()
    assert offer_transfer(db,accounts.farmer,f.id,request).id==offer.id
    with pytest.raises(HTTPException) as exc:
        decide_transfer(db,accounts.farmer,offer.id,"accept")
    assert exc.value.status_code==404
    db.rollback()
    winner=decide_transfer(db,accounts.recipient,offer.id,"accept")
    assert decide_transfer(db,accounts.recipient,offer.id,"accept").received_animal_id==winner.received_animal_id
    db.commit()
    assert db.get(IlmsAnimal,a.id).status=="transferred"
    assert db.get(IlmsAnimal,winner.received_animal_id).farm_id==recipient.id
    tags=db.scalars(select(IlmsAnimalIdentifier).where(IlmsAnimalIdentifier.value=="Transfer-tag")).all()
    assert len(tags)==2 and sum(int(t.active) for t in tags)==1
    assert db.get(IlmsAnimal,winner.received_animal_id).status=="active"


def test_review_checks_scope_and_correction_invalidates_evidence(db_session, accounts):
    db=db_session
    f=farm(db,accounts.farmer)
    other=farm(db,accounts.recipient)
    one=register(db,accounts.farmer,f,"bassa-record",kind="individual")
    two=register(db,accounts.recipient,other,"jos-record",kind="individual")
    db.commit()
    mine=db.scalar(select(IlmsFarmRecord).where(IlmsFarmRecord.animal_id==one.id))
    away=db.scalar(select(IlmsFarmRecord).where(IlmsFarmRecord.animal_id==two.id))
    data=EvidenceCreate(reference="Fixture visit report",idempotency_key="evidence-one")
    with pytest.raises(HTTPException):
        verify_evidence(db,accounts.supervisor,away.id,data)
    db.rollback()
    verify_evidence(db,accounts.supervisor,mine.id,data)
    db.commit()
    first=report(db,accounts.supervisor,"activity")
    assert first.total_records==1
    assert first.rows[0].verified_count==1
    assert first.rows[0].record_id is None
    add_correction(db,accounts.farmer,mine.id,CorrectionCreate(note="Review revised",reason="Synthetic correction",
                                                               idempotency_key="correct-revised"))
    csv=export_csv(db,accounts.supervisor,"activity")
    db.commit()
    assert "Fixture visit report" not in csv
    assert "Review revised" not in csv
    assert "acquired,cattle,1,0" in csv
    assert safe_cell("  =1+1")=="'  =1+1"
    assert db.scalar(select(IlmsRecordAudit.id).where(IlmsRecordAudit.event=="reports.csv.exported")) is not None


def test_report_row_counts_follow_export_scope_and_paging(db_session, accounts):
    db = db_session
    holding = farm(db, accounts.farmer)
    for index in range(3):
        register(db, accounts.farmer, holding, f"page-animal-{index}", kind="individual")
    register(db, accounts.recipient, farm(db, accounts.recipient), "outside-report", kind="individual")
    db.commit()
    own = report(db, accounts.farmer, "activity", farm_id=holding.id, offset=2, limit=2)
    assert own.total_rows == own.total_records == 3 and len(own.rows) == 1
    grouped = report(db, accounts.supervisor, "activity", offset=1, limit=1)
    assert grouped.total_records == 3 and grouped.total_rows == 1 and grouped.rows == []
    empty = report(db, accounts.supervisor, "activity", species="goats")
    assert empty.total_rows == empty.total_records == 0
    last = export_csv(db, accounts.farmer, "activity", farm_id=holding.id, offset=2, limit=2)
    assert str(own.rows[0].record_id) in last and last.count(",acquired,") == 1


def test_assisted_write_requires_assignment_and_consent_reference(db_session, accounts):
    db = db_session
    f = farm(db, accounts.farmer)
    animal = register(db, accounts.farmer, f, "register-observation-animal", kind="individual")
    db.commit()
    data = RecordCreate(activity="weight", animal_id=animal.id, effective_on=when(), quantity="30.0",
                        idempotency_key="extension-reviewed-weight")
    with pytest.raises(HTTPException):
        create_record(db, accounts.extension, f.id, data)
    db.add(IlmsFarmAssignment(farm_id=f.id, user_id=accounts.extension.user_id,
                               assigned_by=accounts.supervisor.user_id, active=True))
    db.commit()
    with pytest.raises(HTTPException):
        create_record(db, accounts.extension, f.id, data)
    result = create_record(db, accounts.extension, f.id, data.model_copy(update={"consent_reference":"Synthetic visit consent"}))
    db.commit()
    assert result.actor_id == accounts.extension.user_id
    assert result.attributes["authorization_reference"] == "Synthetic visit consent"


def test_vaccination_reminder_is_deduplicated_and_still_scoped(db_session, accounts, client):
    from sqlalchemy import text
    from app.ilms.access import get_actor
    from app.main import app

    db = db_session
    owner = accounts.farmer
    profile = farm(db, owner)
    animal = register(db, owner, profile, "vax-record-animal", kind="individual", identifier="synthetic vax 123")
    payload = RecordCreate(activity="vaccination", animal_id=animal.id, effective_on=when(),
                           follow_up_on=when(), idempotency_key="vax-original")
    record = create_record(db, owner, profile.id, payload)
    assert create_record(db, owner, profile.id, payload).id == record.id
    db.commit()
    assert db.scalar(text("SELECT count(*) FROM ilms_notifications WHERE kind='vaccination-reminder'")) == 1
    app.dependency_overrides[get_actor] = lambda: owner
    try:
        path = "/api/v1/ilms/notifications"
        response = client.get(path)
        assert response.status_code == 200, response.text
        assert response.json()["items"][0]["resource_id"] == str(record.id)
        record_url = f"/api/v1/ilms/records/{record.id}"
        assert client.get(record_url).json()["farm_id"] == str(profile.id)
        app.dependency_overrides[get_actor] = lambda: accounts.recipient
        assert client.get(record_url).status_code == 404
        app.dependency_overrides[get_actor] = lambda: accounts.extension
        assert client.get(record_url).status_code == 404
        app.dependency_overrides[get_actor] = lambda: owner
        animal.status = "sold"
        db.commit()
        assert client.get(path).json()["items"] == []
    finally:
        app.dependency_overrides.pop(get_actor, None)
