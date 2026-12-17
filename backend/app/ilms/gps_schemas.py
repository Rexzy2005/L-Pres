"""Normalized server-side contract. No device transport or reporting rate is assumed."""
import json
from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import HTTPException, Request
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictFloat, ValidationError, model_validator


TelemetryKind = Literal["position", "battery", "battery-low", "gate-entry", "gate-exit",
                        "offline", "reconnected", "tamper", "boundary-exit"]
Capability = Literal["coordinates", "battery", "site-events", "connectivity", "tamper", "boundary"]
CAPABILITY: dict[str, str] = {
    "position": "coordinates", "battery": "battery", "battery-low": "battery",
    "gate-entry": "site-events", "gate-exit": "site-events", "offline": "connectivity",
    "reconnected": "connectivity", "tamper": "tamper", "boundary-exit": "boundary",
}
MAX_PAYLOAD = 8192


class StrictInput(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True, allow_inf_nan=False)


class DeviceInput(StrictInput):
    farm_id: UUID
    serial: str = Field(min_length=1, max_length=120, pattern=r"^[A-Za-z0-9][A-Za-z0-9_.:/ -]*$")
    capabilities: list[Capability] = Field(min_length=1, max_length=6)
    stale_after_seconds: int | None = Field(default=None, gt=0, le=2_592_000)


class DeviceStateInput(StrictInput):
    status: Literal["active", "suspended", "revoked"]


class AssociationInput(StrictInput):
    animal_id: UUID | None = None
    site_name: str | None = Field(default=None, min_length=1, max_length=120)

    @model_validator(mode="after")
    def check_target(self):
        if (self.animal_id is None) == (self.site_name is None):
            raise ValueError("Provide either an animal or a site, not both")
        return self


class TelemetryInput(StrictInput):
    event_id: str = Field(min_length=1, max_length=100, pattern=r"^[A-Za-z0-9._:-]+$")
    kind: TelemetryKind
    observed_at: AwareDatetime
    latitude: float | None = Field(default=None, ge=-90, le=90, strict=True)
    longitude: float | None = Field(default=None, ge=-180, le=180, strict=True)
    accuracy_m: float | None = Field(default=None, ge=0, strict=True)
    battery: int | None = Field(default=None, ge=0, le=100, strict=True)
    speed_mps: float | None = Field(default=None, ge=0, le=150, strict=True)
    heading_deg: float | None = Field(default=None, ge=0, lt=360, strict=True)
    altitude_m: float | None = Field(default=None, ge=-1500, le=10000, strict=True)
    satellites: int | None = Field(default=None, ge=0, le=255, strict=True)

    @model_validator(mode="after")
    def validate_shape(self):
        if self.kind == "position":
            if self.latitude is None or self.longitude is None:
                raise ValueError("Position requires both coordinates")
        elif any(v is not None for v in (self.latitude, self.longitude, self.accuracy_m, self.speed_mps,
                                          self.heading_deg, self.altitude_m, self.satellites)):
            raise ValueError("Only position events may carry coordinates")
        if self.kind in {"battery", "battery-low"} and self.battery is None:
            raise ValueError("Battery events require a battery percentage")
        return self


def _unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON key")
        result[key] = value
    return result


async def parse_telemetry(request: Request) -> TelemetryInput:
    if request.headers.get("content-type", "").split(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "Send a JSON telemetry event")
    size = request.headers.get("content-length")
    if size and (not size.isdigit() or len(size) > 6 or int(size) > MAX_PAYLOAD):
        raise HTTPException(413, "Telemetry payload too large")
    buffer = bytearray()
    async for chunk in request.stream():
        if len(buffer) + len(chunk) > MAX_PAYLOAD:
            raise HTTPException(413, "Telemetry payload too large")
        buffer.extend(chunk)
    try:
        return TelemetryInput.model_validate(json.loads(buffer, object_pairs_hook=_unique_pairs))
    except (ValidationError, ValueError, UnicodeDecodeError, RecursionError):
        raise HTTPException(422, "Invalid normalized telemetry") from None


class PolygonInput(StrictInput):
    type: Literal["Polygon"]
    coordinates: list[Annotated[list[tuple[StrictFloat,StrictFloat]],Field(min_length=4,max_length=101)]] = Field(min_length=1,max_length=1)

    @model_validator(mode="after")
    def validate_vertices(self):
        from app.ilms.gps_geometry import validate_ring
        validate_ring(self.coordinates[0])
        return self


class ZoneInput(StrictInput):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None,max_length=500)
    shape: Literal["circle","polygon"] = "circle"
    latitude: float | None = Field(default=None,ge=-85,le=85,strict=True)
    longitude: float | None = Field(default=None,ge=-180,le=180,strict=True)
    radius_m: float | None = Field(default=None,ge=10,le=100_000,strict=True)
    boundary: PolygonInput | None = None
    enabled: bool = True
    tolerance_m: float = Field(default=15,ge=0,le=1000,strict=True)
    confirm_fixes: int = Field(default=3,ge=1,le=20,strict=True)

    @model_validator(mode="after")
    def validate_geometry(self):
        dimensions=(self.latitude,self.longitude,self.radius_m)
        if self.shape=="circle" and (any(v is None for v in dimensions) or self.boundary is not None):
            raise ValueError("A circle requires centre latitude, longitude and radius.")
        if self.shape=="polygon" and (self.boundary is None or any(v is not None for v in dimensions)):
            raise ValueError("A polygon requires a GeoJSON boundary, not circle values.")
        return self


class LibraryZoneInput(ZoneInput):
    farm_id: UUID


class ZoneAssignmentInput(StrictInput):
    fence_id: UUID | None


class LocalZoneEventInput(StrictInput):
    local_event_id: str = Field(min_length=1,max_length=100,pattern=r"^[A-Za-z0-9._:-]+$")
    fence_id: UUID
    fence_version: int = Field(ge=1,le=2_147_483_647,strict=True)
    transition: Literal["entry","exit"]
    latitude: float = Field(ge=-90,le=90,strict=True)
    longitude: float = Field(ge=-180,le=180,strict=True)
    accuracy_m: float | None = Field(default=None,ge=0,le=1_000_000,strict=True)
    observed_at: AwareDatetime
    received_at: AwareDatetime
    buffered: bool = False
    reported_distance_m: float | None = Field(default=None,ge=0,le=20_100_000,strict=True)


class GrantInput(StrictInput):
    officer_id: UUID
    precise: bool = False


class IncidentInput(StrictInput):
    animal_id: UUID
    kind: Literal["missing", "suspected_theft"]
    quantity: int = Field(ge=1, le=100_000, strict=True)
    observed_at: AwareDatetime
    note: str = Field(min_length=1, max_length=1200)


class IncidentUpdateInput(StrictInput):
    action: Literal["note", "review", "follow_up", "close_unresolved", "reopen",
                    "recover", "confirm_loss", "confirm_theft", "withdraw"]
    note: str = Field(min_length=1, max_length=1200)
