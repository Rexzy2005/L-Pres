"""Input constraints for the institutional health and extension API."""
from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from app.ilms.access import DISTRICTS


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class DistrictPayload(Payload):
    district: str

    @field_validator("district")
    @classmethod
    def supported_district(cls, value):
        if value not in DISTRICTS:
            raise ValueError("Select a supported local government area")
        return value


def require_timezone(value):
    if value is not None and value.utcoffset() is None:
        raise ValueError("Use an offset-aware timestamp")
    return value


class CreateReport(Payload):
    idempotency_key: UUID | None = None
    animal_id: UUID
    symptoms: str = Field(min_length=3, max_length=1200)
    affected_count: int = Field(ge=1, le=1_000_000)
    mortality_count: int = Field(default=0, ge=0, le=1_000_000)
    onset_at: datetime
    urgency: Literal["routine", "urgent", "critical"] = "routine"
    description: str | None = Field(default=None, max_length=1600)

    _onset_timezone = field_validator("onset_at")(require_timezone)

    @model_validator(mode="after")
    def check_mortality(self):
        if self.mortality_count > self.affected_count:
            raise ValueError("Mortality cannot exceed the affected count")
        return self


class Attachments(Payload):
    attachment_ids: list[UUID] = Field(max_length=5)


class CaseAction(Payload):
    action: Literal["assign", "review", "request_information", "respond", "assess", "verify", "refer",
                    "field_observation", "resolve"]
    note: str | None = Field(default=None, min_length=3, max_length=1600)
    assignee_id: UUID | None = None
    referral_id: UUID | None = None


class RiskRule(Payload):
    affected_threshold: int = Field(ge=1, le=1_000_000)
    mortality_threshold: int = Field(ge=1, le=1_000_000)


class CreateAdvisory(DistrictPayload):
    title: str = Field(min_length=5, max_length=180)
    source_name: str = Field(min_length=3, max_length=200)
    source_reference: str = Field(min_length=3, max_length=500)
    locality: str | None = Field(default=None, min_length=2, max_length=120)
    species: list[str] = Field(default_factory=list, max_length=16)
    audience: Literal["livestock_farmers", "all_farmers"] = "livestock_farmers"
    severity: Literal["notice", "urgent", "critical"] = "notice"
    guidance: str = Field(min_length=5, max_length=3000)
    expires_at: datetime
    _expiry_timezone = field_validator("expires_at")(require_timezone)

    @field_validator("species")
    @classmethod
    def canonical_species(cls, values):
        unique = list(dict.fromkeys(value.strip().lower() for value in values))
        if any(not value or len(value) > 24 for value in unique):
            raise ValueError("Invalid species target")
        return unique


class CorrectAdvisory(CreateAdvisory):
    reason: str = Field(min_length=5, max_length=1000)


class Reason(Payload):
    reason: str = Field(min_length=3, max_length=1000)


class AssignExtension(DistrictPayload):
    farmer_id: UUID
    worker_id: UUID


class CreateSupport(DistrictPayload):
    idempotency_key: UUID | None = None
    category: Literal["records", "livestock", "health", "market", "other"]
    description: str = Field(min_length=5, max_length=2000)


class SupportAction(Payload):
    action: Literal["assign", "start", "request_information", "respond", "refer", "resolve", "close"]
    note: str | None = Field(default=None, min_length=3, max_length=1600)
    worker_id: UUID | None = None
    case_id: UUID | None = None


class CreateActivity(DistrictPayload):
    farmer_id: UUID
    kind: Literal["visit", "observation", "follow_up", "assisted_onboarding"]
    title: str = Field(min_length=3, max_length=180)
    note: str | None = Field(default=None, max_length=1600)
    consent_reference: str | None = Field(default=None, min_length=3, max_length=200)
    support_id: UUID | None = None
    case_id: UUID | None = None
    due_at: datetime | None = None
    _due_timezone = field_validator("due_at")(require_timezone)

    @model_validator(mode="after")
    def check_kind(self):
        if self.kind in {"visit", "follow_up"} and self.due_at is None:
            raise ValueError("A visit or follow-up needs a scheduled date")
        if self.kind == "assisted_onboarding" and not self.consent_reference:
            raise ValueError("Record the farmer's consent")
        return self


class ActivityAction(Payload):
    action: Literal["complete", "cancel"]
    outcome: str = Field(min_length=3, max_length=1600)


class VetSubmission(DistrictPayload):
    user_id: UUID | None = None
    name: str = Field(min_length=3, max_length=160)
    practice: str = Field(min_length=3, max_length=160)
    credential_reference: str = Field(min_length=3, max_length=200)
    public_contact: str = Field(min_length=3, max_length=180)


class VetReview(Reason):
    decision: Literal["approved", "declined", "revoked"]


class ResourceCreate(DistrictPayload):
    kind: Literal["guide", "workshop"]
    title: str = Field(min_length=3, max_length=180)
    description: str = Field(min_length=5, max_length=2000)
    source_reference: str = Field(min_length=3, max_length=500)
    scheduled_at: datetime | None = None
    _scheduled_timezone = field_validator("scheduled_at")(require_timezone)

    @model_validator(mode="after")
    def check_workshop(self):
        if self.kind == "workshop" and self.scheduled_at is None:
            raise ValueError("Provide a workshop schedule")
        return self


class ResourceReview(Reason):
    decision: Literal["approved", "withdrawn"]
