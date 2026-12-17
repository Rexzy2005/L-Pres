"""Recovery delivery provider port. Nothing is sent without an explicit configuration."""
import logging
import os
from urllib.parse import urlsplit

import httpx

logger = logging.getLogger(__name__)


class RecoveryDelivery:
    """POST a single recovery SMS to the organization's approved HTTPS gateway."""

    @property
    def configured(self) -> bool:
        try:
            target = urlsplit(os.environ.get("ILMS_RESET_SMS_URL", ""))
        except ValueError:
            return False
        return bool(target.scheme == "https" and target.hostname and not target.username and not target.password
                    and not target.query and not target.fragment and os.environ.get("ILMS_RESET_SMS_TOKEN"))

    def send(self, phone: str, code: str) -> bool:
        if not self.configured:
            return False
        try:
            with httpx.Client(timeout=5, follow_redirects=False) as client:
                response = client.post(os.environ["ILMS_RESET_SMS_URL"], headers={
                    "Authorization": "Bearer " + os.environ["ILMS_RESET_SMS_TOKEN"],
                }, json={
                    "to": "+234" + phone[1:],
                    "message": "Your L-PRES ILMS recovery code is " + code + ". It expires in 10 minutes. Do not share it.",
                })
            if response.is_success:
                return True
        except (httpx.HTTPError, ValueError, KeyError):
            pass
        logger.warning("ILMS account recovery gateway did not accept the message")
        return False


def get_recovery_delivery() -> RecoveryDelivery:
    return RecoveryDelivery()
