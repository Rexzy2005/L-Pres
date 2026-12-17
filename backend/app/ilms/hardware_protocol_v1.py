"""ILMS v1's authorized JSON wire adapter; not evidence of physical firmware compatibility."""
from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime
from functools import lru_cache
import json
from math import isfinite
from pathlib import Path
import re
from typing import Any
from uuid import UUID

from jsonschema import Draft202012Validator, FormatChecker
from jsonschema.exceptions import ValidationError

from .hardware_transport import PermanentEventError

CONTRACT_ID = "ilms-v1"
MAX_V1_BYTES = 8192
SCHEMA_PATH = Path(__file__).with_name("hardware_protocol_v1.schema.json")
UID = r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}"
TOPIC = re.compile(r"ilms/v1/devices/(?P<uid>"+UID+r")/(?P<family>telemetry|heartbeat|events|presence|config/ack|commands/ack|sms)", re.ASCII)
DECODE = {"telemetry":"telemetry","heartbeat":"device_status","presence":"device_status",
          "config/ack":"config_ack","commands/ack":"command_ack","sms":"sms_receipt"}
ENCODE = {"config":"config","command":"commands"}
CHECKER = FormatChecker()
ISO = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$",re.ASCII)


@CHECKER.checks("date-time")
def iso_datetime(value: Any) -> bool:
    if not isinstance(value,str):
        return True  # JSON Schema's explicit type constraint handles nonstrings.
    if not ISO.fullmatch(value):
        return False
    try:
        return datetime.fromisoformat(value).tzinfo is not None
    except ValueError:
        return False


def no_duplicate_key(pairs):
    value = {}
    for k,v in pairs:
        if k in value:
            raise ValueError("Duplicate JSON key")
        value[k]=v
    return value


def finite_float(value):
    number=float(value)
    if not isfinite(number):
        raise ValueError("Nonfinite JSON value")
    return number


def no_nan(_name):
    raise ValueError("Nonfinite JSON value")


@lru_cache(maxsize=1)
def schema() -> dict:
    with SCHEMA_PATH.open(encoding="utf-8") as document:
        return json.load(document)


@lru_cache(maxsize=9)
def validator(family: str):
    contract=schema()
    reference=contract["x-ilms-topic-schemas"][family]["$ref"]
    return Draft202012Validator({"$schema":contract["$schema"],"$defs":contract["$defs"],"$ref":reference},
                                format_checker=CHECKER)


class IlmsV1Codec:
    contract_id = CONTRACT_ID

    def decode(self,topic: str,payload: bytes) -> Mapping[str, Any]:
        match = TOPIC.fullmatch(topic)
        if not match or not 1<=len(payload)<=MAX_V1_BYTES:
            raise PermanentEventError("Invalid ILMS v1 topic or packet size")
        family = match["family"]
        try:
            message=json.loads(payload.decode("utf-8"),object_pairs_hook=no_duplicate_key,parse_constant=no_nan,parse_float=finite_float)
            validator(family).validate(message)
            if type(message["version"]) is not int or message["device_uid"]!=match["uid"]:
                raise ValueError("Topic and envelope identities do not match")
            body=dict(message["body"])
            if family == "events":
                kind = "local_boundary" if body["kind"]=="local_boundary" else "telemetry"
                if kind=="local_boundary":
                    del body["kind"]
            else:
                kind = DECODE[family]
            return {"device_id":match["uid"],"credential":message["credential"],"type":kind,"body":body}
        except (ValueError,UnicodeError,RecursionError,ValidationError):
            # Never chain ValidationError: it can contain payload credentials or location data.
            raise PermanentEventError("Invalid ILMS v1 event") from None

    def encode(self,envelope: Mapping[str, Any]) -> tuple[str, bytes]:
        try:
            family = ENCODE[envelope["type"]]
            uid = str(UUID(str(envelope["device_id"])))
            event_id = str(UUID(str(envelope["id"])))
            expiry = envelope["expires_at"]
            if isinstance(expiry,datetime):
                expiry=expiry.isoformat()
            message = {"version":1,"device_uid":uid,"dispatch_id":event_id,
                       "expires_at":expiry,"body":dict(envelope["body"])}
            validator(family).validate(message)
            payload = json.dumps(message,ensure_ascii=False,allow_nan=False,separators=(",",":")).encode("utf-8")
            if len(payload)>MAX_V1_BYTES:
                raise ValueError("Oversized MQTT packet")
            return f"ilms/v1/devices/{uid}/{family}", payload
        except (TypeError,KeyError,ValueError,ValidationError):
            raise PermanentEventError("Invalid ILMS v1 dispatch") from None


CODEC = IlmsV1Codec()
