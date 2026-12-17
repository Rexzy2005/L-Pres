# L-PRES pitch records

Use the real sign-in, workspace APIs and PostgreSQL with entirely fictional people and operations. This is not an official outbreak advisory, a GPS reading, or an invitation to contact any login identifier. Public exchange fixture titles carry a small `[Demo]` suffix; visibility still follows each role’s normal permissions. No second administrator or staff global grants are created. Use the existing authorized administrator to show oversight where production preflight permits.

## Demo route

- Livestock: open Kuru Ridge, browse a month of daily feeding, production and financial records, then answer the manure collection request.
- Crop: open Gyel Field Growers, find cattle manure, show pending collection and messages, then look at its outbound dry maize stover and haulm listings.
- Market partner: open the approved Plateau Harvest Cooperative, browse the goat offer and show a pending buyer request.
- Extension worker and coordinator: review assigned farmers, support request and scheduled dry-season records visit.
- Health officer and supervisor: open the fictional animal observation in the scoped case queue. It is not a diagnosis.
- Value-chain officer: open the scoped exchange and example review queue.
- Security officer: see the historical missing animal report. There is no synthetic GPS fix or hardware telemetry.

The phone-shaped identifiers are synthetic and must never receive SMS or calls. Generate each password privately from the deployment secret, never write credentials to Git, logs, files served by the app, or Actions artifacts. The password for each role is the first 32 lowercase hex characters of HMAC-SHA256 with key `ILMS_PITCH_PASSWORD_KEY` and message `lpres-pitch/v1/<role>`. Role order for the suffixes 01 through 09 is `farmer, crop, partner, extension, health, supervisor, value, coordinator, security`. Deliver credentials only in the private handoff.

## GitHub Actions only

The `ILMS pitch data` workflow validates a real migrated ephemeral PostgreSQL instance, all nine logins, the historic record count, role-scoped exchange and conversation reads, idempotency, and deactivation.

Preferred: dispatch from main with `SEED L-PRES PITCH` after provisioning a separate database named `lpres_pitch` and pointing an independent API/frontend release at it. Configure environment `ilms-pitch` with secrets `ILMS_PITCH_DATABASE_URL` (direct TLS Neon URI) and `ILMS_PITCH_PASSWORD_KEY`, plus environment variable `ILMS_PITCH_DATABASE_HOST`.

Exceptional authorized production flow: dispatch from main with `SEED L-PRES PRODUCTION PITCH` under the existing restricted `ilms-neon-production` environment and its required reviewer. It uses the existing `DATABASE_MIGRATION_URL` secret and `ILMS_NEON_MIGRATION_HOST` variable for verification, plus `ILMS_PITCH_PASSWORD_KEY`. It does not run migrations or change existing identities. It aborts unless the exact database at the configured Neon host is current, and no other operational accounts, farms or listings exist. If no active existing ILMS admin covers Jos South, the workflow reports that oversight is unavailable without granting it. Genuine demo role permissions are not a separate tenant; leave the production flow unused on any operational installation. Do not enable outbound notification providers for these logins. Use the isolated stack instead.

Immediately after an authorized production pitch, dispatch `DISABLE L-PRES PRODUCTION PITCH`. It suspends only the reserved accounts, revokes their sessions, and closes their listings without deleting activity or editing other users. A new dataset is never created automatically on deploy, and rerunning the seed never changes password hashes or restores disabled accounts.

## Same link and login, separately stored sample data

The public Vercel site and the farmer/staff workspaces do not change. Configure
the existing Vercel site's server-only `ILMS_PITCH_API_ORIGIN` to the isolated
L-PRES Render API (service name `lpres-ilms-pitch-api`, never the live L-PRES
API or Jari). It must be an HTTPS origin under the allowed Render service name.
Only the nine reserved sign-in numbers route there. Phone formatting is
normalized just as in FastAPI. Each backend has separate HttpOnly access and
refresh cookies; successful sign-in clears the other pair. No pitch credential
is sent to the live API by the gateway. If the pitch API is not configured,
pitch login fails closed and never falls back to the live database.

Bring up the new API with the same backend revision/migration head as the
frontend, its own fresh `SECRET_KEY`, and the separately scoped
`lpres_pitch` database credential. Seed it using the protected isolated
workflow above and reuse the original protected pitch password key if the
owner wants the original credentials. Do not clone the production database,
copy actual customer records or configure outbound notifications/storage
with production credentials. Confirm that regular live accounts cannot read
pitch sessions and that real district registrations do not affect the
separate sample dataset. Never change the existing live database guard.
To restore previously issued passwords without ever exporting the original key,
configure the direct TLS sample database URI as secret `ILMS_PITCH_DATABASE_URL`
and its direct host as variable `ILMS_PITCH_DATABASE_HOST` in the existing
protected `ilms-neon-production` environment. Dispatch
`RESTORE L-PRES SAMPLE LOGINS` on main and have the required reviewer verify
that the destination is the separate sample host. The restore job cannot read
the production database URL, rejects the production host, and uses the
isolated migration/seed path for the `lpres_pitch` database only.

No change to live administrator permissions is part of this repair: viewing
live farmer records and administrating the isolated fictional dataset are
separate privileges. Do not provision a second administrator as part of seeding.
