"""Offline configuration tests. No database connections or migrations."""

import unittest

from pydantic import ValidationError
from sqlalchemy.engine import make_url

from app.core.config import Settings


# Synthetic credentials and unallocated placeholder endpoints.
POOL = "postgresql://runtime:dummy%40secret@ep-ilms-placeholder-pooler.eu-central-1.aws.neon.tech/ilms?sslmode=require&channel_binding=require"
DIRECT = "postgres://migrator:dummy%25secret@ep-ilms-placeholder.eu-central-1.aws.neon.tech/ilms?sslmode=verify-full"
LOCAL = "postgresql+psycopg://local:placeholder@localhost:5432/ilms"


def settings(runtime=POOL, direct=None, **changes):
    return Settings(
        _env_file=None,
        DATABASE_URL=runtime,
        DATABASE_MIGRATION_URL=direct,
        ENVIRONMENT="production",
        SECRET_KEY="ci-placeholder-not-a-real-secret-for-production-validation",
        BACKEND_CORS_ORIGINS=["https://lpres-ilms.vercel.app"],
        **changes,
    )


class NeonConnectionTests(unittest.TestCase):
    def test_pooled_runtime_and_direct_alembic_preserve_encoding(self):
        result = settings(POOL, DIRECT)
        runtime = make_url(result.DATABASE_URL.get_secret_value())
        migration = make_url(result.migration_connection_url().get_secret_value())
        self.assertEqual(runtime.drivername, "postgresql+psycopg")
        self.assertEqual(runtime.password, "dummy@secret")
        self.assertEqual(runtime.query["channel_binding"], "require")
        self.assertEqual(migration.drivername, "postgresql+psycopg")
        self.assertEqual(migration.password, "dummy%secret")
        self.assertEqual(migration.username, "migrator")
        self.assertNotIn("dummy", repr(result))

    def test_pooled_neon_without_direct_uri_is_allowed_for_runtime_only(self):
        result = settings()
        with self.assertRaisesRegex(ValueError, "direct Neon"):
            result.migration_connection_url()

    def test_direct_neon_and_legacy_local_keep_single_uri_fallback(self):
        for uri in (DIRECT, LOCAL):
            with self.subTest(uri=uri.split("@")[-1]):
                result = settings(uri)
                self.assertEqual(result.migration_connection_url(), result.DATABASE_URL)

    def test_tls_required_without_echoing_the_secret(self):
        with self.assertRaises(ValidationError) as caught:
            settings(POOL.replace("sslmode=require", "sslmode=disable"), DIRECT)
        self.assertIn("must use TLS", str(caught.exception))
        self.assertNotIn("dummy", str(caught.exception))

    def test_pooler_cannot_be_used_as_the_migration_uri(self):
        with self.assertRaisesRegex(ValidationError, "direct Neon endpoint"):
            settings(POOL, POOL)

    def test_different_neon_endpoint_or_database_cannot_be_used_for_migrations(self):
        for direct in (DIRECT.replace("ilms-placeholder", "other-placeholder"),
                       DIRECT.replace("/ilms?", "/other?"), LOCAL):
            with self.assertRaises(ValidationError):
                settings(POOL, direct)

    def test_redirecting_uri_parameters_are_rejected(self):
        with self.assertRaisesRegex(ValidationError, "not in overrides"):
            settings(POOL + "&hostaddr=192.0.2.1")

    def test_existing_supabase_session_pooler_is_preserved(self):
        old = "postgresql://runtime:dummy@local-placeholder.pooler.supabase.com:5432/postgres?sslmode=require"
        result = settings(old)
        self.assertEqual(result.migration_connection_url(), result.DATABASE_URL)


if __name__ == "__main__":
    unittest.main()
