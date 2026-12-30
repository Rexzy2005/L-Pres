"""Transactional in-app notifications and durable, opt-in delivery work."""
from datetime import datetime, timedelta, timezone
from typing import Protocol
from uuid import UUID, uuid4

from sqlalchemy import text
from sqlalchemy.orm import Session

CHANNELS = ("in_app", "sms", "email", "push")
MAX_ATTEMPTS = 5


# This checks current ownership and status, not the state when the job was queued.
# It is used without interpolation of user-supplied SQL.
CURRENT_RESOURCE = """(n.kind <> 'vaccination-reminder' OR EXISTS (
    SELECT 1 FROM ilms_farm_records fr
    JOIN ilms_animals a ON a.id=fr.animal_id AND a.farm_id=fr.farm_id
    JOIN ilms_farms f ON f.id=fr.farm_id
    WHERE fr.id=n.resource_id AND f.owner_id=n.recipient_id AND f.active AND a.status='active'
      AND fr.follow_up_on >= (now() AT TIME ZONE 'Africa/Lagos')::date))
    AND (n.kind <> 'disease_advisory' OR right(COALESCE(n.event_key,''), 10) <> (chr(58) || 'published') OR EXISTS (
      SELECT 1 FROM ilms_disease_advisories a JOIN ilms_advisory_receipts r ON r.advisory_id=a.id
      WHERE a.id=n.resource_id AND r.recipient_id=n.recipient_id AND a.status='published' AND a.expires_at > now()))"""


def category_allowed_sql(kind: str, recipient: str) -> str:
    # Only trusted SQL column/parameter expressions are passed to this builder.
    return f"""COALESCE((
        SELECT (p.notification_preferences ->> CASE
            WHEN {kind} = 'disease_advisory' THEN 'healthAdvisories'
            WHEN {kind} = 'vaccination-reminder' THEN 'farmReminders'
            WHEN {kind} = 'message' THEN 'messages'
            WHEN left({kind}, 6) = 'trade_' THEN 'exchangeUpdates'
            WHEN left({kind}, 10) = 'extension_' OR {kind} = 'support_request' THEN 'extensionUpdates'
            ELSE ''
        END)::boolean FROM ilms_profiles p WHERE p.user_id={recipient}
    ), true)"""


def preference(db: Session, user_id: UUID, kind: str, channel: str) -> bool:
    value = db.execute(text("""
        SELECT """ + category_allowed_sql(":kind", ":user") + """ AND COALESCE((
            SELECT enabled FROM ilms_notification_preferences
            WHERE user_id=:user AND kind IN (:kind, '*') AND channel=:channel
            ORDER BY (kind=:kind) DESC LIMIT 1
        ), :in_app)
    """), {"user":user_id, "kind":kind, "channel":channel,"in_app":channel == "in_app"}).scalar_one()
    return bool(value)


def notify(db: Session, recipient_id: UUID, kind: str, title: str, body: str = "", *,
           resource_type: str | None = None, resource_id: UUID | None = None,
           event_key: str | None = None, available_at: datetime | None = None) -> UUID | None:
    """Record a domain event in the caller's transaction; no provider or commit."""
    recipient = UUID(str(recipient_id))
    active = db.execute(text("SELECT 1 FROM users WHERE id=:id AND status='active'"), {"id":recipient}).scalar()
    if not active:
        return None
    channels = [name for name in CHANNELS[1:] if preference(db, recipient, kind, name)]
    if not channels and not preference(db, recipient, kind, "in_app"):
        return None
    available_at = available_at or datetime.now(timezone.utc)
    identifier = db.execute(text("""
        INSERT INTO ilms_notifications(id,recipient_id,kind,title,body,resource_type,resource_id,event_key,available_at)
        VALUES(:id,:recipient,:kind,:title,:body,:resource_type,:resource_id,:event_key,:available_at)
        ON CONFLICT(recipient_id,event_key) DO NOTHING RETURNING id
    """), {"id":uuid4(), "recipient":recipient, "kind":kind[:48], "title":title[:160], "body":body[:1000],
           "resource_type":resource_type, "resource_id":resource_id, "event_key":event_key, "available_at":available_at}).scalar()
    if identifier is None:
        return None
    for channel in channels:
        db.execute(text("""
            INSERT INTO ilms_delivery_outbox(id,notification_id,channel,next_attempt_at)
            VALUES(:id,:notification,:channel,:available_at)
        """), {"id":uuid4(), "notification":identifier, "channel":channel, "available_at":available_at})
    return identifier


class DestinationUnavailable(Exception):
    """No eligible destination. Suppress this job rather than retrying it."""


class DeliveryProvider(Protocol):
    def submit(self, recipient: UUID, template: str, *, idempotency_key: str) -> str:
        """Return the real provider's acceptance reference; raise on failure.

        The adapter must resolve an independently verified destination and must
        deduplicate retries by key (or decline use with this worker). Never send
        private message, health, or incident content in an external alert.
        """


def process_one(db: Session, providers: dict[str, DeliveryProvider]) -> bool:
    """Claim and process one due job. Run from an explicitly configured worker."""
    if not providers:
        return False
    configured = [channel for channel in CHANNELS[1:] if channel in providers]
    if not configured:
        return False
    token = uuid4()
    db.execute(text("""
        UPDATE ilms_delivery_outbox SET status='failed',last_error='attempt_limit',
            lease_until=NULL,claim_token=NULL,updated_at=now()
        WHERE channel = ANY(:channels) AND status='processing' AND lease_until<=now() AND attempts>=:maximum
    """), {"maximum":MAX_ATTEMPTS, "channels":configured})
    row = db.execute(text("""
        WITH next AS (
            SELECT id FROM ilms_delivery_outbox
            WHERE channel = ANY(:channels) AND attempts < :maximum AND (
                (status IN ('queued','retry') AND next_attempt_at<=now()) OR
                (status='processing' AND lease_until<=now())
            )
            ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED
        )
        UPDATE ilms_delivery_outbox o SET status='processing',attempts=o.attempts+1,
            lease_until=now()+interval '5 minutes',claim_token=:token,updated_at=now()
        FROM next,ilms_notifications n WHERE o.id=next.id AND n.id=o.notification_id
        RETURNING o.id,o.channel,o.attempts,n.recipient_id,n.kind,n.id AS notification_id
    """), {"channels":configured,"maximum":MAX_ATTEMPTS,"token":token}).mappings().one_or_none()
    db.commit()
    if row is None:
        return False
    active = db.execute(text("SELECT 1 FROM users WHERE id=:id AND status='active'"), {"id":row["recipient_id"]}).scalar()
    current_scope = db.execute(
        text("SELECT 1 FROM ilms_notifications n WHERE n.id=:id AND " + CURRENT_RESOURCE),
        {"id":row["notification_id"]},
    ).scalar()
    allowed = active and current_scope and preference(db,row["recipient_id"],row["kind"],row["channel"])
    db.commit()
    reference, error, status = None, None, "suppressed"
    if allowed:
        try:
            reference = providers[row["channel"]].submit(row["recipient_id"], "workspace_update", idempotency_key=str(row["id"]))
            if not reference or len(reference)>255:
                raise ValueError("Provider did not acknowledge the request")
            status = "accepted"
        except DestinationUnavailable:
            status = "suppressed"
        except Exception:
            reference = None
            error = "submission_failed"
            status = "failed" if row["attempts"] >= MAX_ATTEMPTS else "retry"
    db.execute(text("""
        UPDATE ilms_delivery_outbox SET status=:status,provider_reference=:reference,last_error=:error,
            next_attempt_at=:retry_at,lease_until=NULL,claim_token=NULL,updated_at=now()
        WHERE id=:id AND claim_token=:token
    """), {"status":status,"reference":reference,"error":error,
           "retry_at":datetime.now(timezone.utc)+timedelta(minutes=min(2**row["attempts"],60)),
           "id":row["id"],"token":token})
    db.commit()
    return True


def acknowledge_delivery(db: Session, channel: str, provider_reference: str) -> bool:
    """Only a separately authenticated provider webhook may call this function."""
    result=db.execute(text("""
        UPDATE ilms_delivery_outbox SET status='delivered',updated_at=now()
        WHERE channel=:channel AND provider_reference=:reference AND status='accepted'
    """), {"channel":channel,"reference":provider_reference})
    return bool(result.rowcount)
