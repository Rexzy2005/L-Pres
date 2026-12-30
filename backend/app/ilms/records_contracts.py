from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field

Label = Annotated[str, Field(min_length=1, max_length=120)]
SpeciesCode = Annotated[str, Field(min_length=1, max_length=24, pattern=r"^[a-z0-9_]+$")]
Money = Annotated[Decimal, Field(ge=0, max_digits=15, decimal_places=2)]
Amount = Annotated[Decimal, Field(gt=0, max_digits=15, decimal_places=2)]
Qty = Annotated[Decimal, Field(gt=0, le=1_000_000, max_digits=15, decimal_places=3)]
Activity = Literal[
    "feeding", "feed_purchase", "feed_stock_opening", "feed_stock_loss", "production", "weight",
    "illness", "vaccination", "treatment", "recovery", "breeding", "birth", "mortality", "acquisition",
    "sale", "group_movement", "inventory_correction", "expense", "income",
]
ReportKind = Literal["population", "activity", "health", "feed", "production", "finance"]


class In(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True, extra="forbid", allow_inf_nan=False)


class Out(BaseModel):
    model_config = ConfigDict(from_attributes=True)


class FarmCreate(In):
    name: Label
    district: Annotated[str, Field(min_length=1, max_length=100)]
    community: Annotated[str, Field(min_length=1, max_length=100)]
    species: list[SpeciesCode] = Field(default_factory=list, max_length=20)


class FarmUpdate(In):
    name: Label | None = None
    community: Annotated[str, Field(min_length=1, max_length=100)] | None = None
    species: list[SpeciesCode] | None = Field(default=None, max_length=20)


class FarmOut(Out):
    id: UUID
    owner_id: UUID
    name: str
    district: str
    community: str
    farm_type: str
    active: bool
    preferences: dict
    created_at: datetime


class SpeciesOut(Out):
    code: str
    label: str
    production_units: dict


class Idempotent(In):
    idempotency_key: Annotated[str, Field(min_length=8, max_length=100, pattern=r"^[A-Za-z0-9_.:-]+$")]


class AnimalCreate(Idempotent):
    name: Label
    species: SpeciesCode
    kind: Literal["individual", "group"]
    count: int = Field(default=1, ge=1, le=1_000_000)
    group_id: UUID | None = None
    group_purpose: Literal["identify_existing", "new_animal"] | None = None
    identifier: Annotated[str, Field(min_length=1, max_length=100)] | None = None
    issuer: Annotated[str, Field(min_length=1, max_length=100)] | None = None
    breed: Annotated[str, Field(max_length=100)] | None = None
    sex: Literal["male","female","mixed"] | None = None
    born_on: date | None = None
    acquired_on: date | None = None
    acquisition_source: Literal["acquired","born"] = "acquired"
    weight_kg: Qty | None = None
    purpose: Annotated[str, Field(max_length=100)] | None = None
    other_species: Annotated[str, Field(max_length=80)] | None = None
    notes: Annotated[str, Field(max_length=500)] | None = None
    cost: Amount | None = None
    paid: Money = Decimal(0)


class AnimalOut(Out):
    id: UUID
    farm_id: UUID
    species: str
    name: str
    kind: str
    status: str
    group_id: UUID | None
    unidentified_count: int
    attributes: dict
    created_at: datetime


class IdentifierOut(Out):
    id: UUID
    issuer: str
    value: str
    active: bool


class FeedStockCreate(Idempotent):
    name: Label
    unit: Literal["kg","bags","litres","bales","tonnes"]
    reorder_level: Annotated[Decimal,Field(ge=0,max_digits=15,decimal_places=3)] = Decimal(0)


class FeedStockOut(Out):
    id: UUID
    farm_id: UUID
    name: str
    unit: str
    balance: Decimal
    reorder_level: Decimal


class RecordCreate(Idempotent):
    activity: Activity
    effective_on: date
    animal_id: UUID | None = None
    target_animal_id: UUID | None = None
    stock_id: UUID | None = None
    quantity: Qty = Decimal(1)
    unit: Annotated[str, Field(min_length=1,max_length=24)] | None = None
    product: Annotated[str, Field(min_length=1,max_length=40)] | None = None
    species: SpeciesCode | None = None
    note: Annotated[str, Field(max_length=500)] | None = None
    follow_up_on: date | None = None
    amount: Amount | None = None
    paid: Money = Decimal(0)
    adjustment: Literal["add","remove"] | None = None
    completed: bool | None = None
    consent_reference: Annotated[str, Field(min_length=3,max_length=160)] | None = None


class RecordOut(Out):
    id: UUID
    farm_id: UUID
    animal_id: UUID | None
    target_animal_id: UUID | None
    stock_id: UUID | None
    actor_id: UUID
    activity: str
    effective_on: date
    follow_up_on: date | None
    quantity: Decimal
    population_delta: int
    unit: str | None
    note: str | None
    attributes: dict
    created_at: datetime


class CorrectionCreate(Idempotent):
    note: Annotated[str,Field(min_length=1,max_length=500)]
    reason: Annotated[str,Field(min_length=1,max_length=500)]


class CorrectionOut(Out):
    id: UUID
    record_id: UUID
    actor_id: UUID
    note: str
    reason: str
    created_at: datetime


class LedgerOut(Out):
    id: UUID
    record_id: UUID
    direction: str
    amount: Decimal
    settled: Decimal
    outstanding: Decimal
    payment_status: str


class SettlementCreate(Idempotent):
    amount: Amount
    effective_on: date
    reason: Annotated[str,Field(min_length=1,max_length=240)]
    correction: bool = False


class SettlementOut(Out):
    id: UUID
    entry_id: UUID
    effective_on: date
    amount: Decimal
    reason: str


class ReceivingCodeOut(Out):
    code: str
    expires_at: datetime


class TransferOffer(Idempotent):
    animal_id: UUID
    receiving_code: Annotated[str,Field(min_length=16,max_length=24,pattern=r"^[A-Fa-f0-9]+$")]
    quantity: int = Field(default=1,ge=1,le=1_000_000)


class TransferDecision(In):
    decision: Literal["accept","decline","cancel"]


class TransferOut(Out):
    id: UUID
    source_farm_id: UUID
    target_farm_id: UUID
    animal_id: UUID
    received_animal_id: UUID | None
    quantity: int
    status: str
    created_at: datetime
    decided_at: datetime | None


class EvidenceCreate(Idempotent):
    reference: Annotated[str,Field(min_length=3,max_length=160)]


class EvidenceOut(Out):
    id: UUID
    record_id: UUID
    reviewer_id: UUID
    reference: str
    created_at: datetime


class ReportRow(Out):
    record_id: UUID | None = None
    activity: str
    effective_on: date | None = None
    species: str | None = None
    unit: str | None = None
    quantity: Decimal | None = None
    amount: Decimal | None = None
    settled: Decimal | None = None
    evidence: Literal["verified", "reported"] | None = None
    reported_count: int | None = None
    verified_count: int | None = None


class ReportOut(Out):
    kind: ReportKind
    scope: Literal["farm", "institution"]
    date_from: date | None
    date_to: date | None
    total_records: int
    total_rows: int
    records_offset: int
    records_limit: int
    metrics: dict
    rows: list[ReportRow]
