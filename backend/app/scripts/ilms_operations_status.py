"""Read-only operational indicators, not a readiness probe or a synthetic delivery."""
import json

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session



BACKLOG = text("""
    WITH jobs AS (
        SELECT channel, status,
            CASE WHEN status IN ('queued','retry') THEN next_attempt_at
                 WHEN status = 'processing' THEN lease_until END AS due_at
        FROM ilms_delivery_outbox
        WHERE status IN ('queued','retry','processing','failed')
    )
    SELECT channel, count(*) FILTER (WHERE due_at <= now()) AS due,
           count(*) FILTER (WHERE status = 'failed') AS failed,
           extract(epoch FROM now() - min(due_at) FILTER (WHERE due_at <= now()))::bigint AS oldest_due_seconds
    FROM jobs GROUP BY channel
""")


def status(db: Session) -> dict:
    from app.ilms.comms.delivery import configured_gateway
    from app.ilms.comms.storage import storage_configuration
    from app.ilms.identity_delivery import RecoveryDelivery
    from app.ilms.tracker_status import position_counts

    try:
        storage_configuration()
        storage = True
    except HTTPException:
        storage = False
    queues = {name: {"due": 0, "failed": 0, "oldest_due_seconds": None} for name in ("sms", "push", "email")}
    for channel, due, failed, age in db.execute(BACKLOG):
        if channel in queues:
            queues[channel] = {"due": due, "failed": failed, "oldest_due_seconds": age}
    return {
        "database": "readable",
        "configured_not_probed": {
            "private_storage": storage, "recovery_sms": RecoveryDelivery().configured,
            "notification_sms": configured_gateway() is not None,
        },
        "delivery": queues,
        "tracker_positions": position_counts(db),
    }


def main() -> int:
    try:
        from app.database.session import SessionLocal
        with SessionLocal() as db:
            db.execute(text("SET TRANSACTION READ ONLY"))
            db.execute(text("SET LOCAL statement_timeout = '10s'"))
            report = status(db)
    except Exception:
        # Configuration and database errors may contain hosts, connection details or values.
        print(json.dumps({"status": "unavailable"}))
        return 2
    print(json.dumps(report, sort_keys=True))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
