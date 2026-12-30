"""Opt-in transactional SMS. No recovery credentials or domain content."""
import json
import os
import re
from dataclasses import dataclass, field
from http.client import HTTPSConnection
from urllib.parse import urlsplit
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.orm import Session

from .notifications import DestinationUnavailable


@dataclass(frozen=True)
class Gateway:
    host: str
    path: str
    token: str = field(repr=False)


def configured_gateway() -> Gateway | None:
    if os.getenv("ILMS_NOTIFICATION_SMS_ENABLED") != "1":
        return None
    url = os.getenv("ILMS_NOTIFICATION_SMS_URL", "")
    token = os.getenv("ILMS_NOTIFICATION_SMS_TOKEN", "")
    if not re.fullmatch(r"https://[A-Za-z0-9.-]+(?::[0-9]+)?(?:/[A-Za-z0-9._~/-]*)?", url):
        return None
    if not re.fullmatch(r"[!-~]+", token):
        return None
    endpoint = urlsplit(url)
    try:
        if endpoint.port == 0:
            return None
    except ValueError:
        return None
    return Gateway(endpoint.netloc, endpoint.path or "/", token)


def verified_phone(db: Session, recipient: UUID) -> str | None:
    phone = db.execute(text("""
        SELECT u.phone FROM users u JOIN ilms_profiles p ON p.user_id=u.id
        WHERE u.id=:recipient AND u.status='active' AND p.phone_verified_at IS NOT NULL
    """), {"recipient": recipient}).scalar_one_or_none()
    if phone and re.fullmatch(r"0[789][01][0-9]{8}", phone):
        return "+234" + phone[1:]
    return None


def available_channels(db: Session, recipient: UUID) -> dict[str, bool]:
    sms = configured_gateway() is not None and verified_phone(db, recipient) is not None
    return {"in_app": True, "sms": sms, "email": False, "push": False}


class SmsProvider:
    def __init__(self, db: Session, gateway: Gateway):
        self.db = db
        self.gateway = gateway

    def submit(self, recipient: UUID, template: str, *, idempotency_key: str) -> str:
        phone = verified_phone(self.db, recipient)
        if not phone or template != "workspace_update":
            raise DestinationUnavailable
        connection = HTTPSConnection(self.gateway.host, timeout=5)
        try:
            connection.request("POST", self.gateway.path,
                               body=json.dumps({"to": phone, "template": template}),
                               headers={"Content-Type": "application/json",
                                        "Authorization": "Bearer " + self.gateway.token,
                                        "Idempotency-Key": idempotency_key})
            response = connection.getresponse()
            if response.status not in (200, 201, 202):
                raise ValueError("Gateway rejected submission")
            body = response.read(4097)
            if len(body) > 4096:
                raise ValueError("Oversized acknowledgment")
            receipt = json.loads(body)
            if receipt.get("accepted") is not True:
                raise ValueError("Missing acceptance")
            reference = receipt.get("reference")
            if not isinstance(reference, str) or str(UUID(reference)) != reference or not UUID(reference).int:
                raise ValueError("Missing opaque reference")
            return reference
        finally:
            connection.close()
