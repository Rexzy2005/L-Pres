"""Deployment health does not run migrations."""

from sqlalchemy import text

from app.ilms.schema import schema_ready


def test_readiness_requires_migrated_schema(client, db_session):
    assert client.get("/live").status_code == 200
    assert client.get("/ready").status_code == 200
    assert schema_ready(db_session.connection())
    db_session.execute(text("DELETE FROM alembic_version"))
    assert not schema_ready(db_session.connection())
    db_session.rollback()
    assert client.get("/ready").status_code == 200
