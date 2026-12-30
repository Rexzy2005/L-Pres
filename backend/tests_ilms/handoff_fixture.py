"""Seed only prerequisites for browser handoffs in the disposable live CI job."""

import json
import os
import sys
from datetime import timedelta

from sqlalchemy import insert
from sqlalchemy.engine import make_url


def main():
    required = {"GITHUB_ACTIONS": "true", "LPRES_CI_LIVE": "1", "ENVIRONMENT": "test"}
    if any(os.environ.get(key) != value for key, value in required.items()):
        raise SystemExit("Handoff fixture requires the isolated live CI job")

    url = make_url(os.environ.get("DATABASE_URL", ""))
    if (url.drivername != "postgresql+psycopg" or url.host != "127.0.0.1" or not url.port
            or url.database != "ilms_ci" or url.username != "ilms_ci" or url.query):
        raise SystemExit("Handoff fixture requires disposable loopback PostgreSQL")

    from app.database.session import SessionLocal, engine
    from app.ilms.records_models import IlmsAnimal, IlmsFarmRecord
    from app.ilms.records_service import when
    from tests_ilms.dashboard_fixture import NOW, animal, farm, person

    if engine.url != url:
        raise SystemExit("Unexpected application database binding")

    district = "Kanam"
    phones = {
        "farmer": "08090000101",
        "health": "08090000102",
        "extension": "08090000103",
        "coordinator": "08090000104",
        "supervisor": "08090000105",
        "value": "08090000106",
    }
    with SessionLocal.begin() as db:
        users = {role: person(db, phone, role, district, "CI handoff " + role)
                 for role, phone in phones.items()}
        holding = farm(db, users["farmer"].id, "CI handoff holding", district)
        subject = animal(db, holding.id, "CI handoff cow")
        # The selected cow must be outside both the initial search page and
        # the old 200-item limit. Keep all rows inside this disposable district.
        subject.created_at = NOW - timedelta(days=2002)
        db.execute(insert(IlmsAnimal), [
            dict(farm_id=holding.id, name=f"CI herd {i}", species="cattle", kind="individual")
            for i in range(201)
        ])
        today = when()
        db.execute(insert(IlmsFarmRecord), [
            dict(farm_id=holding.id, animal_id=subject.id, actor_id=users["farmer"].id, activity="weight",
                 effective_on=today - timedelta(days=i), quantity=300, unit="kg")
            for i in range(2001)
        ])

    json.dump({"district": district, "phones": phones}, sys.stdout)


if __name__ == "__main__":
    main()
