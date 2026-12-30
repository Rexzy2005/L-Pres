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

The live workspace home was only quick links and a notification count. A first pass read several existing list and report endpoints in the browser. That under-counted farms, mixed unread notifications into the Messages figure, and could show zeroes when a request failed. The home now calls one `GET /workspace/summary`. Counts are SQL aggregates over the caller's full authorized scope, messages are unread conversation messages, and an unavailable figure stays unavailable. The review workspace remains the default frontend CI path until that suite moves onto the live API. Surfaces stay square and separate by tone, with a visible focus outline. Icons stay on Lucide.

## DEC-005: Require an explicit live build and scope operations on the server

Date: 30 December 2026.

Vercel production builds must set `NEXT_PUBLIC_ILMS_LIVE=true`. A missing flag must fail the build rather than silently present a browser-only review product. The isolated review and farmer pilot remain available for regression coverage, not as fallbacks for live data.

Use the existing FastAPI and PostgreSQL boundary. First-holding provisioning is opt-in and serialized per account. Health and support keys deduplicate an unchanged submission within the current form, not arbitrary offline edits. Authorization uses the action, district and relationship, not a union of unrelated grants. An external SMS adapter remains opt-in and separate from password reset. No schema change or provider activation is required by this revision.
