"""Seed only prerequisites for browser handoffs in the disposable live CI job."""

import json
import os
import sys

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
    from tests_ilms.dashboard_fixture import animal, farm, person

    if engine.url != url:
        raise SystemExit("Unexpected application database binding")

    district = "Kanam"
    phones = {
        "farmer": "08090000101",
        "health": "08090000102",
        "extension": "08090000103",
        "coordinator": "08090000104",
        "supervisor": "08090000105",
    }
    with SessionLocal.begin() as db:
        users = {role: person(db, phone, role, district, "CI handoff " + role)
                 for role, phone in phones.items()}
        holding = farm(db, users["farmer"].id, "CI handoff holding", district)
        animal(db, holding.id, "CI handoff cow")

    json.dump({"district": district, "phones": phones}, sys.stdout)


if __name__ == "__main__":
    main()
