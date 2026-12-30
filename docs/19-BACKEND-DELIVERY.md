# ILMS backend delivery and Render handoff

The connected Next.js frontend forwards allowlisted operations to this FastAPI service via its same-origin route. Review mode is not an operational deployment. Follow the [controlled cutover procedure](17-DEPLOYMENT-AND-HANDOVER.md) before accepting real records.

## Verification and migrations

- GitHub Actions uses an ephemeral PostgreSQL 16 service. One job upgrades a clean database; the other initializes the prior legacy revision with a fixture, upgrades and checks the original record survived. Both run the new API integration tests on the migrated PostgreSQL database.
- The fresh-db job also runs the existing tests and builds an OpenAPI JSON artifact from the actual FastAPI routes. The live browser workflow also starts FastAPI and Next.js against disposable PostgreSQL.
- Production migration and deployment are not part of this implementation PR.

## Deployment configuration (prepare only)

| Setting | Value |
| --- | --- |
| Repository | Rexzy2005/L-Pres |
| Root directory | `backend` |
| Python | `3.12` (see `.python-version`) |
| Build | `pip install -r requirements.txt` |
| Start | `uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1 --proxy-headers` |
| Liveness | `GET /live`; no DB call |
| Render readiness | `GET /ready`; returns 503 if PostgreSQL is inaccessible or the schema has not reached the shipped revision |
| Legacy API exposure | `ENABLE_LEGACY_API=false` on the ILMS Render service. Existing legacy code and regression coverage remain; this service mounts only the ILMS operational routes. |
| Auto deployment | Off in the Blueprint; confirm it is also disabled on any pre-existing service |
| Browser origin | `https://lpres-ilms.vercel.app` (update to the separately authorized origin if it changes) |

After approval, stage `ENVIRONMENT=production`, a private `SECRET_KEY`, a pooled `DATABASE_URL`, and exact `BACKEND_CORS_ORIGINS` in Render. Put the corresponding direct `DATABASE_MIGRATION_URL` only in the backend or protected migration environment; the normal runtime must not require the elevated migration role. Copy connection URLs from the same database and branch, preserve TLS, and use **Save only** to avoid deployment. See [Neon infrastructure](18-NEON-INFRASTRUCTURE.md).

For a later, explicitly authorized production migration: protect the GitHub environment `ilms-neon-production` with required reviewers and main-only deployment branches. Save the direct migration URL as its `DATABASE_MIGRATION_URL` secret and the exact direct Neon hostname as its non-secret `ILMS_NEON_MIGRATION_HOST` variable. Run **ILMS authorized Neon migration** from **main** with the required confirmation text. The runner uses a transaction advisory lock and verifies the resulting Alembic head. Review the run before manually deploying the approved SHA to Render. No frontend database credentials.

Optional production values are documented in `backend/.env.production.example`. `ILMS_RESET_SMS_URL` and `ILMS_RESET_SMS_TOKEN` activate the password-reset gateway. `ILMS_STORAGE_PROVIDER=neon` plus the `NEON_STORAGE_*` settings activate an authorized private branch bucket. Until configured, neither endpoint falsely reports a completed provider operation. The durable queue has an [optional one-shot SMS worker](20-NOTIFICATION-DELIVERY.md). It is separate from password recovery, disabled by default and not scheduled by the Render web service.

Alembic does not grant ordinary logins access to tables on its own. The existing legacy tables have row-level security enabled and no public policies. Before using distinct runtime and migration logins, define and verify authorized runtime permissions and RLS access with actual staging accounts. The migration workflow must have privileges for its DDL; never expose either credential to browsers. Bootstrap institutional access separately using the documented [identity procedure](ILMS-IDENTITY-API.md), not a default account or migration seed.
