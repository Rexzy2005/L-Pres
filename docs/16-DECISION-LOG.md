# ILMS decision log

## DEC-001: Build the product frontend first

The current approved brief replaces the standalone demo with the actual ILMS product frontend within the existing Next.js application. The canonical requirements and role/security documents remain unchanged. Use scoped asynchronous services for identity, operations and temporary local data. Keep the backend unchanged unless the authorized GPS hardware contract permits verified work. The storage adapter can be replaced with FastAPI clients without changing screen navigation. Frontend permissions are not a production authority.

## DEC-002: Preserve Git history and verify remotely

The demonstration PR was already merged. Remove its user-facing implementation through the replacement review PR rather than rewriting main or undoing unrelated changes. Retain reusable domain behavior and regression cases. GitHub Actions is the only verification environment; no developer-machine builds, dependencies or tests are required.


## DEC-003: Keep database migration off the Render startup path

Existing FastAPI and SQLAlchemy remain authoritative; Neon receives normal application connections through a pooled URI. Alembic uses the direct endpoint for the same database. Render startup starts one API process without DDL. Its readiness probe checks the committed Alembic head. An explicit, main-only GitHub Actions dispatch uses a protected environment and a transaction-scoped advisory lock on the authorized direct endpoint. Production remains inactive until the owner approves both migration and deployment.

ILMS routes stay separate from the legacy poultry contracts; no destructive conversion or automatic account promotion. Model and API shape can evolve independently of the existing client until its separate cutover.

## DEC-004: Own the MQTT broker and protocol

Use ILMS-owned EMQX Cloud Serverless for the native trackers, with our versioned MQTT v1 contract over TLS and a separate FastAPI worker on Render. Keep Neon/PostGIS as the application's data authority and Vercel as the UI host. Never depend on the Cattle Trace account, broker keys, Supabase or APIs. Separate each device's broker authentication from the ILMS ingest token; restrict topic access per authenticated username, with explicit broker-wide fallback denial. Use direct MQTT in both directions; leave webhook forwarding disabled. Keep integration off by default and CI independent of real broker credentials. Live broker activation, firmware compatibility, and physical acceptance are distinct gates. See [broker setup](19-EMQX-SETUP.md) and [v1 protocol](18-MQTT-PROTOCOL.md).
