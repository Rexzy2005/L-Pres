"""Manual GitHub Actions entry point; never called during app startup."""

import os
import sys

from alembic import command
from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool

from app.core.config import is_neon_host, settings
from app.ilms.schema import alembic_config, expected_heads, schema_ready


def run() -> None:
    if settings.DATABASE_MIGRATION_URL is None:
        raise ValueError("Missing direct migration URL")
    target = make_url(settings.migration_connection_url().get_secret_value())
    named_host = (os.environ.get("ILMS_NEON_MIGRATION_HOST") or "").strip().lower()
    if not is_neon_host(target.host) or target.host.lower() != named_host:
        raise ValueError("The migration endpoint does not match the authorized Neon host")
    if len(expected_heads()) != 1:
        raise ValueError("The committed migration graph has no single head")
    engine = create_engine(target, poolclass=NullPool, connect_args={"connect_timeout": 15}, hide_parameters=True)
    try:
        with engine.begin() as connection:
            loaded = connection.scalar(text("SELECT pg_try_advisory_xact_lock(188282, 9916)"))
            if not loaded:
                raise RuntimeError("Another migration is in progress")
            connection.execute(text("SET LOCAL lock_timeout = '30s'"))
            connection.execute(text("SET LOCAL statement_timeout = '5min'"))
            config = alembic_config()
            config.attributes["connection"] = connection
            command.upgrade(config, "head")
            if not schema_ready(connection):
                raise RuntimeError("Database did not reach the expected revision")
    finally:
        engine.dispose()


if __name__ == "__main__":
    try:
        run()
    except Exception as error:
        # Exception messages or SQL parameters can include provider metadata.
        sys.exit(f"Authorized migration did not complete ({type(error).__name__}); check configuration and migration logs.")
    print("Verified migration head: " + ", ".join(sorted(expected_heads())))
