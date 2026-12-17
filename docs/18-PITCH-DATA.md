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
