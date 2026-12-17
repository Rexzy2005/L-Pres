# ILMS decision log

## DEC-001: Build the product frontend first

The current approved brief replaces the standalone demo with the actual ILMS product frontend within the existing Next.js application. The canonical requirements and role/security documents remain unchanged. Use scoped asynchronous services for identity, operations and temporary local data. Keep the backend unchanged unless the authorized GPS hardware contract permits verified work. The storage adapter can be replaced with FastAPI clients without changing screen navigation. Frontend permissions are not a production authority.

## DEC-002: Preserve Git history and verify remotely

The demonstration PR was already merged. Remove its user-facing implementation through the replacement review PR rather than rewriting main or undoing unrelated changes. Retain reusable domain behavior and regression cases. GitHub Actions is the only verification environment; no developer-machine builds, dependencies or tests are required.


## DEC-003: Keep database migration off the Render startup path

Existing FastAPI and SQLAlchemy remain authoritative; Neon receives normal application connections through a pooled URI. Alembic uses the direct endpoint for the same database. Render startup starts one API process without DDL. Its readiness probe checks the committed Alembic head. An explicit, main-only GitHub Actions dispatch uses a protected environment and a transaction-scoped advisory lock on the authorized direct endpoint. Production remains inactive until the owner approves both migration and deployment.

ILMS routes stay separate from the legacy poultry contracts; no destructive conversion or automatic account promotion. Model and API shape can evolve independently of the existing client until its separate cutover.

## DEC-004: Operational home reads server aggregates

Date: 18 December 2026.

The live workspace home was only quick links and a notification count. It now reads existing ILMS report, health, trade, extension and institutional endpoints. Farmer population and money come from `/reports/{kind}`, which already applies inventory and settlement rules. List screens that return a page are labelled as the latest page when the page is full. The review workspace stays available for the existing frontend CI until that suite is moved onto the live API. Surfaces continue to separate with background tone rather than outlines, and icons stay on Lucide.
