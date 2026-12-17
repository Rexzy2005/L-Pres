"""Checks and fixtures for the isolated GitHub Actions PostgreSQL service."""

import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from sqlalchemy import text
from sqlalchemy.engine import make_url

from app.core.config import settings
from app.database.session import engine
from app.ilms.schema import schema_ready
from app.main import app
from scripts.schema_reference import describe_schema

LEGACY_ID = "c9ad8ddd-2928-4acd-b014-a7537a38f972"


def main(scenario: str) -> None:
    target = make_url(settings.DATABASE_URL.get_secret_value())
    if settings.ENVIRONMENT != "test" or target.host != "127.0.0.1" or target.database != "ilms_ci":
        raise SystemExit("This script accepts only the isolated CI database")
    if scenario == "seed-legacy":
        with engine.begin() as conn:
            conn.execute(
                text(
                    "INSERT INTO users (id, full_name, phone, hashed_password, role, status, created_at, updated_at) "
                    "VALUES (:id, 'Legacy fixture', '+2347000000000', 'no-login-fixture', 'farmer', 'active', now(), now())"
                ),
                {"id": LEGACY_ID},
            )
        return
    with engine.connect() as conn:
        assert schema_ready(conn), "Unexpected Alembic heads"
        if scenario == "fresh":
            Path("ilms-schema.md").write_text(describe_schema(conn) + "\n")
        if scenario == "legacy-upgrade":
            assert conn.scalar(text("SELECT full_name FROM users WHERE id = :id"), {"id": LEGACY_ID}) == "Legacy fixture"
    with TestClient(app) as client:
        assert client.get("/health").status_code == 200
        assert client.get("/ready").status_code == 200
        schema = client.get("/api/v1/openapi.json")
        assert schema.status_code == 200
        if scenario == "fresh":
            Path("ilms-openapi.json").write_text(json.dumps(schema.json(), indent=2, sort_keys=True) + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
