"""Manually dispatched CI connectivity check. Do not print connection details."""

import os

from sqlalchemy import create_engine, text
from sqlalchemy.engine import make_url
from sqlalchemy.pool import NullPool

from app.core.config import Settings, is_neon_host


def main() -> int:
    uri = os.environ.get("NEON_CI_DATABASE_URL")
    if not uri:
        print("NEON_CI_DATABASE_URL is not configured in the GitHub neon-ci environment.")
        return 1
    engine = None
    try:
        config = Settings(_env_file=None, DATABASE_URL=uri, ENVIRONMENT="test")
        connection_url = make_url(config.DATABASE_URL.get_secret_value())
        if not is_neon_host(connection_url.host):
            raise ValueError("The CI connection is not Neon.")
        engine = create_engine(
            connection_url,
            poolclass=NullPool,
            hide_parameters=True,
            connect_args={"connect_timeout": 10},
        )
        with engine.connect() as connection, connection.begin():
            connection.execute(text("SET TRANSACTION READ ONLY"))
            if connection.execute(text("SELECT 1")).scalar_one() != 1:
                raise RuntimeError("Unexpected connectivity result.")
    except Exception:
        print("Read-only Neon check failed. Review the staging endpoint, role and TLS settings.")
        return 1
    finally:
        if engine is not None:
            engine.dispose()
    print("Neon connection verified with a read-only SELECT 1.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
