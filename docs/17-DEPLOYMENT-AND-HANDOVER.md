# ILMS release and handover

**Release boundary:** this is a candidate for institutional review, not a deployment receipt. A successful PR check or Vercel preview does not approve a rollout. Record the release owner, approved commit, environments, privacy decision, support contact, incident lead, change window and rollback authority privately. Do not put secrets, customer information or location history into the PR.

## System and environments

| Component | Supported release path |
| --- | --- |
| Web | Next.js, React and TypeScript in `frontend`, Node 22 in CI. Vercel production builds require `NEXT_PUBLIC_ILMS_LIVE=true` exactly. Set `ILMS_SUPPORT_PHONE` only to an approved public number (`+` and 8 to 15 digits). Otherwise `/support` links to the institution. |
| Gateway | The browser sends same-origin requests to `/api/ilms-live`. The Next.js server keeps access and refresh tokens in HTTP-only cookies, checks origin and forwards approved methods to `https://lpres-ilms-api.onrender.com/api/v1/ilms`. Confirm that exact target before enabling live mode. A live-mode preview is not an isolated database. `NEXT_PUBLIC_API_URL` does not change this gateway. |
| API | Python 3.12, FastAPI, SQLAlchemy and Alembic in `backend`. Use the [Render settings](19-BACKEND-DELIVERY.md) with one API process, no automatic migrations, no legacy routes on the ILMS service, and explicit deployments. |
| Data | PostgreSQL 16 in CI, [approved Neon project](18-NEON-INFRASTRUCTURE.md) for a hosted environment. Distinct pooled runtime and direct migration credentials. [Private object storage](19-ILMS-COMMS-CONTRACT.md) is separate from database backups. |
| Devices and delivery | A real tracker needs its own authenticated adapter, connectivity and approved data plan. Password reset, optional notification SMS and storage require separate provider acceptance. No scheduled delivery worker is installed with the web service. |

Use [GitHub Actions](13-TESTING-AND-QUALITY-ASSURANCE.md) for software verification. The [README](../README.md) retains legacy setup commands for reference only. Do not point a developer machine at an operational database or live gateway. Leave `LPRES_CI_LIVE`, `LPRES_CI_PILOT` and `LPRES_FARMER_PILOT` unset in production. Browser review is synthetic only. Never import test users, pilot fixtures or pitch data into operational accounts.

## Release checklist, in order

1. **Freeze and review.** Record the approved SHA and the last compatible frontend and API releases. Check the PostgreSQL fresh and legacy upgrade jobs, browser workflows, frontend build, configuration and isolated fixture checks on that exact revision. Inspect `dashboard-screenshots`, including narrow mobile amounts, focus and error states. Do not merge or promote solely because checks passed.
2. **Prepare data and recovery.** Confirm the branch, TLS, private bucket, least-privileged runtime access, row-level security behavior, backup schedule, retention and approved recovery time and data-loss targets. Test an isolated restore of both database and private files with dispatch disabled. Capture revision, elapsed time, recovery point and result without private data. No accepted restore means no operational cutover.
3. **Check the schema.** This change adds no migration. Compare the actual revision to the approved Alembic head. If behind, stop and separately authorize the protected main-only migration described in [backend delivery](19-BACKEND-DELIVERY.md). Use a direct credential for that operation only. Never run DDL at Render startup or use pitch workflows for provisioning.
4. **Stage the API.** Store `ENVIRONMENT=production`, `SECRET_KEY`, pooled `DATABASE_URL`, exact HTTPS `BACKEND_CORS_ORIGINS` and `ENABLE_LEGACY_API=false` in the approved runtime. Use the platform secret store, never the browser or source tree. Deploy the authorized API revision manually. Require `GET /live` and `GET /ready` to return 200. Readiness does not test providers, RLS or user permissions.
5. **Prepare access.** Use the [identity procedure](ILMS-IDENTITY-API.md) to enroll an existing approved active administrator, never a default password. If no eligible principal exists, stop for owner provisioning. Global scope needs a separate decision. Confirm an administrator and backup operator, scoped invitations and a tested support route before opening registration.
6. **Build the web release.** Verify the gateway target, production origin, HTTPS and the live flag at build time. Never use review mode as a fallback for a failed API. Before admitting users, verify the approved hosted release with designated test accounts in separate browser sessions. Start with one authorized group. Record the release decision and all unmet optional capabilities.

## Acceptance record

For each row, retain the date, responsible owner, approved environment and SHA, outcome and a redacted evidence reference. An advertised feature must pass. Leave unapproved integrations disabled and label their absence explicitly.

| Owner | Evidence required before sign-off |
| --- | --- |
| Product and field lead | Register and sign in, verify first holding and second-farm choice, then reopen the saved record on another device. Exercise mobile and low-bandwidth use, interrupted saves, role-specific alerts, reports and consent. Confirm target district size and response times under representative load. |
| Institutional administrator | Verify a farmer without exposing contact details. Assign a worker and resolve a request through farmer closure. Record a visit, moderate a marketplace action and confirm another district cannot act. Check an illness review, referral restrictions, separate advisory approval and acknowledgment. |
| Data and support owners | Approve privacy, financial and GPS retention, archive, deletion and correction procedures. Test suspension, sign-out, assisted identity verification and recovery with an approved recipient. Use a private case reference to track corrections to resolution. Never request passwords or codes. |
| Storage operator | Upload and retrieve an authorized private file, deny an unrelated account, verify a restored checksum, and test a temporary provider failure. Never expose a public bucket or log a signed URL. |
| Device lead | Follow the [tracker contract](19-GPS-INGESTION-CONTRACT.md) with approved hardware. Demonstrate pairing, authenticated fix, owner and explicitly authorized officer access, signal loss, stale age, recovery, reassignment without inherited positions, and incident resolution. Synthetic telemetry is not field acceptance. |
| Delivery operator | Validate reset SMS separately. For optional [notification SMS](20-NOTIFICATION-DELIVERY.md), approve costs, destination verification, template, pending queue, retry deduplication and the worker schedule. Demonstrate an opted-in closed-browser update and opt-out suppression. A provider acceptance is not a delivery receipt. |

## Operations and rollback

- Assign owners for API readiness, write errors, latency, storage, delivery backlog and tracker freshness. Use [private status checks](21-OPERATIONS-STATUS.md) from a controlled backend environment. A missing snapshot is not zero backlog. Keep aggregate reports private and logs free of contact, message and location data.
- On staff handover, inventory assigned farms, cases, grants, organisations and devices. Reassign open work through authorized workflows, revoke obsolete grants and invitations, and suspend departing accounts. Confirm access is denied in the old session and audit the changes. Review grants regularly and rotate credentials using the approved secret store.
- If access boundaries fail, saves are unconfirmed, or readiness degrades, stop expansion. Restrict affected writes, pause dispatch and preserve audit history. Notify the incident lead. Revert the frontend and API to the last compatible approved live versions. Recheck readiness, authorization, persistence and outstanding jobs before resuming. Do not replay uncertain writes or downgrade the database automatically.
- If integrity is in doubt, isolate the affected data. Have the owner authorize a restore to a separate destination. Reconcile writes and accepted delivery jobs since the recovery point before switching traffic. Keep dispatch disabled until duplicate delivery risk has been reviewed.
- Before widening access, review dependency updates and CI, restore drills, provider contracts, usage limits, staffing and support escalation. Budget against actual database, file retention, hosting, message volume, tracker hardware, SIM/data and field support requirements. No pricing, funding or vendor commitment is assumed.
