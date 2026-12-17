import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.database.base import Base
from app.database.session import get_db
from app.main import app
from app.models.user import User
from app.services.auth import AuthService
from app.shared.enums import UserRole, AccountStatus

# Isolated SQLite in-memory test database for non-destructive testing
TEST_DATABASE_URL = "sqlite:///:memory:"

engine = create_engine(
    TEST_DATABASE_URL,
    connect_args={"check_same_thread": False},
    poolclass=StaticPool,
)
TestingSessionLocal = sessionmaker(autocommit=False, autoflush=False, bind=engine)

# Legacy suite retains its original SQLite fixture. PostgreSQL-backed ILMS is
# exercised separately by tests_ilms against the migrated Actions service.
LEGACY_TABLES = [table for table in Base.metadata.sorted_tables if not table.name.startswith("ilms_")]


@pytest.fixture(scope="function")
def db_session():
    """Create all tables in the test database for each test, yield session, and drop tables after."""
    Base.metadata.create_all(bind=engine, tables=LEGACY_TABLES)
    session = TestingSessionLocal()
    try:
        yield session
    finally:
        session.close()
        Base.metadata.drop_all(bind=engine, tables=LEGACY_TABLES)


@pytest.fixture(scope="function")
def client(db_session):
    """FastAPI TestClient with overridden get_db dependency pointing to in-memory test database."""
    def override_get_db():
        try:
            yield db_session
        finally:
            pass

    app.dependency_overrides[get_db] = override_get_db
    with TestClient(app) as test_client:
        yield test_client
    app.dependency_overrides.clear()

