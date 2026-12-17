"""Use the GitHub Actions PostgreSQL service. Never truncate an external database."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import inspect
from sqlalchemy.engine import make_url

from app.core.config import settings
from app.database.session import SessionLocal, engine
from app.main import app


@pytest.fixture(autouse=True)
def isolate_postgres():
    url = make_url(settings.DATABASE_URL.get_secret_value())
    if settings.ENVIRONMENT != "test" or url.host != "127.0.0.1" or url.database != "ilms_ci":
        pytest.fail("ILMS integration tests require the isolated PostgreSQL CI service")
    yield
    with engine.begin() as conn:
        tables = [name for name in inspect(conn).get_table_names(schema="public") if name not in {"alembic_version", "ilms_species", "spatial_ref_sys"}]
        if tables:
            quote = conn.dialect.identifier_preparer.quote
            conn.exec_driver_sql("TRUNCATE " + ", ".join("public." + quote(name) for name in tables) + " RESTART IDENTITY CASCADE")


@pytest.fixture
def db_session():
    with SessionLocal() as db:
        yield db


@pytest.fixture
def client():
    with TestClient(app) as test_client:
        yield test_client
