# L-PRES progress

Last updated: 17 December 2026 (WAT)

[Live frontend](https://lpres-ilms.vercel.app/) · [Requirements](docs/03-PRODUCT-REQUIREMENTS.md) · [Backend handoff](docs/17-FRONTEND-BACKEND-HANDOFF.md)

## Merged and verified

| Change | Status |
| --- | --- |
| [#2](https://github.com/Rexzy2005/L-Pres/pull/2) Replace the standalone demo with the L-PRES frontend | Merged. Landing, onboarding, and five role-based workspaces. |
| [#3](https://github.com/Rexzy2005/L-Pres/pull/3) Complete frontend workflows and mobile dashboard | Merged. Fixed header, hidden-scrollbar navigation, custom dropdowns, role-specific bottom tabs, and redesigned Resource Exchange. Adds reporting, attachments, veterinary and extension workflows, tracking incidents, and staff controls. |
| [#4](https://github.com/Rexzy2005/L-Pres/pull/4) Full-screen hero and L-PRES branding | Merged. Slideshow, two-line wordmark, and updated loader. |
| [#5](https://github.com/Rexzy2005/L-Pres/pull/5) Sync hero imagery and copy | Merged. Distinct stories for livestock, records, communication, tracking, and illness reporting. |
| [#6](https://github.com/Rexzy2005/L-Pres/pull/6) Keep Profile in the dashboard | Merged. Profile, preferences, and security stay in the workspace. [Mobile regression check](https://github.com/Rexzy2005/L-Pres/actions/runs/49967579595) passed. |
| [#7](https://github.com/Rexzy2005/L-Pres/pull/7) Separate illness reporting and nearby outbreak warnings | Merged. Sixth hero slide added. [Hero checks](https://github.com/Rexzy2005/L-Pres/actions/runs/49967974398) and [frontend checks](https://github.com/Rexzy2005/L-Pres/actions/runs/49967974446) passed. |
| [#9](https://github.com/Rexzy2005/L-Pres/pull/9) Clarify Early Disease Alerts | Merged as `3cdce3b`. Platform Features and the slideshow distinguish nearby outbreak warnings and precautions from reporting illness on your farm. [Mobile and desktop checks](https://github.com/Rexzy2005/L-Pres/actions/runs/49969913214) passed. SMS remains planned. |
| GitHub About | Updated the repository description to summarize the platform and its scope. |

Vercel production builds from `main`. The deployment at `6a65980` was verified **Ready** and included the workspace profile fix and the first outbreak-warning slide. PR #9 updates both places where Early Disease Alerts are explained.

## Backend infrastructure preparation

- Approved: Vercel frontend, Render FastAPI, Neon PostgreSQL and Object Storage, GitHub Actions. Neon Realtime requires a fit and authorization review.
- Configured in this change: environment-based Neon runtime URI and a separate direct Alembic URI, TLS safeguards, and a GitHub Actions configuration workflow. No change to the frontend, auth stack or Render Blueprint.
- The CLI callback is not a development prerequisite. The owner will stage the Neon database values in Render; optional live CI verification needs a protected non-production secret. No backend deployment or production migration is in scope. See [Neon infrastructure](docs/18-NEON-INFRASTRUCTURE.md).

## Backend delivery on `feat/ilms-complete-backend`

The frontend and browser adapters stay unchanged. [PR #11](https://github.com/Rexzy2005/L-Pres/pull/11) implements the backend. The [PostgreSQL Actions run](https://github.com/Rexzy2005/L-Pres/actions/runs/49976462884) verified both clean initialization and legacy migration at `27d7cc4`, with 25 ILMS tests on each migrated database and 60 configuration/legacy checks in the fresh job. This does not verify a live provider or deployed environment. The [API and schema artifact](https://github.com/Rexzy2005/L-Pres/actions/runs/49976462884/artifacts/17081355887) records the exact tested contract.

| Phase | Status | Evidence and next checkpoint |
| --- | --- | --- |
| 0: Baseline and contract audit | IMPLEMENTED | Established the prior PostgreSQL head and [server counterpart matrix](docs/10-API-DOCUMENTATION.md). |
| 1: PostgreSQL, verification and deployment controls | VERIFIED | Neon configuration in [#10](https://github.com/Rexzy2005/L-Pres/pull/10); branch adds clean and legacy-upgrade PostgreSQL CI, schema-aware readiness and a gated migration workflow. Both migration paths and the Render route boundary passed in Actions. |
| 2: Identity, sessions and permissions | IMPLEMENTED | Persist accounts, scoped grants and auditable actions; preserve the legacy API. |
| 3–4: Farms, livestock, custody, records and finance | IMPLEMENTED | Model ownership, inventory, monetary records and reports. |
| 5: Health, advisories and extension | IMPLEMENTED | Separate privately reported symptoms from authorized area-wide advice. |
| 6: Exchange and market linkage | IMPLEMENTED | Manage approvals, listings, reservations, outcomes and complaints. |
| 7: Tracking and livestock security | IMPLEMENTED | Secure device identity, normalized telemetry, scoped location history and incidents. |
| 8–9: Communications, notifications, storage, reporting | IMPLEMENTED | Private scoped conversations, persistent delivery queue and attachment boundaries. |
| 10: Backend integration, migrations and regression checks | VERIFIED | Actual HTTP flows exercised against isolated PostgreSQL, including farmer → health officer → extension → private messaging and notifications. Real providers and frontend cutover are separate. |
| 11: Render handoff, deployment and frontend cutover | IMPLEMENTED / DEFERRED | Prepare rollout instructions now; deployment and cutover are not authorized in this phase. |

## Pending integration

- **Live tracking:** Confirm the device model, transport, and sample telemetry with the hardware team. Verify the latest fix, timestamps, and no-signal behavior with one physical device before expanding the rollout.
- **Production identity and data:** Connect server sessions, role checks, and persistent records. The shipped frontend currently uses browser-local review data and is not ready for real farmer records or credentials.
- **Alerts and recovery:** Connect approved advisory sources and a delivery provider for SMS, push, and account recovery. The UI does not send those messages today; in-app background availability is persisted, while closed-browser external delivery still needs an approved worker and provider setup.
- **Private attachments and operational review:** Connect access-controlled storage and prepare real accounts and site-specific checks before onboarding farmers.

Update this log when a PR ships or a blocker changes. Record the PR, the check or deployment evidence, and the next dependency. Keep feature requirements and detailed contracts in `docs/`.

## Farmer frontend cutover preview

- Production Render API and Neon migration are live; `/ready` returned HTTP 200. Vercel production remains on the existing frontend experience.
- `feat/lpres-farmer-api-preview` connects sign-in, farmer profile and farm setup, animal registration, and farm records to the existing ILMS endpoints. The browser receives no bearer token in JavaScript or localStorage. HTTP-only cookies carry the preview session.
- The browser test uses two independent contexts plus a separate farmer against temporary PostgreSQL and the real FastAPI app in GitHub Actions. Run results go in the preview PR. No synthetic accounts or records are written to production as part of CI.
- Staff, exchange, alerts, tracking and other screens remain outside this preview slice.

## Live workspace cutover

- PR #12 is merged; Vercel built the preview-only farmer workflow without switching production.
- This branch wires the existing sign-in, onboarding, account and workspace navigation to authenticated live services in the production mode. Legacy browser-backed review data is not loaded by the live workspace or its auth screens. Existing unconnected legacy page groups redirect to the live product; no backfill from browser storage is attempted.
- Cutover is staged: verify the protected full-workspace preview and isolated GitHub Actions suite, then deploy any prerequisite API changes before enabling the production mode.
- External SMS/push delivery, private Neon object storage and physical tracking require approved configuration or hardware validation. An unavailable provider stays unavailable; operational screens do not fabricate records or delivery.

### L-PRES pitch dataset

- Added an explicit, privately credentialed seed for all nine non-admin roles with 30 days of livestock records, activity for the crop farm, and cross-role market offers, requests and conversations. No admin, published outbreak advisory, or simulated device telemetry is provisioned.
- GitHub Actions is the only verification path. The pitch workflow uses a separate Neon database by default. A gated production data-only operation refuses operational datasets and does not provision admin access; the post-pitch operation disables only the seeded accounts and their listings. See [pitch setup and walkthrough](docs/18-PITCH-DATA.md).

### Public marketplace preview (review)

- Added landing navigation, public category browsing and listing detail; sellers control public preview visibility. Anonymous details are deliberately minimized and existing accounts retain workspace access rules.
- A guest request uses existing sign-in and exact-listing return. Sign-in and onboarding never submit a transaction.
- Additive migration and verification are tracked in [Public marketplace](docs/19-PUBLIC-MARKETPLACE.md). GitHub Actions is the only automated verification path.

### Native collar tracking and mobile farmer controls
- Added farm-bound collar claims, durable native configuration, device commands and modem receipts to the existing tracking domain.
- Extended safe zones and device/cloud event reconciliation; kept physical protocol separate behind a verified TLS MQTT codec.
- Farmer tracking adds responsive claim, pairing, last-known status, safe-zone editing, command status, alerts and preferences.
- Added isolated PostgreSQL and real workspace browser coverage for GitHub Actions. No local builds, migrations or tests, no production changes.
- Physical acceptance remains pending firmware alignment to ILMS v1, scoped broker credentials, an authorized worker and collar/SIM verification. See [native hardware operations](docs/21-NATIVE-HARDWARE-OPERATIONS.md).


#### Independent MQTT cutover
- Protocol: fixed ILMS v1 topics, strict machine-readable payloads, and a reviewed server-side codec.
- Broker setup: documented EMQX Serverless identity, explicit default deny, per-collar rules, TLS and Render worker configuration. Live owner-managed provisioning pending.
- Automated verification: isolated PostgreSQL/PostGIS, existing backend regressions and the TLS MQTT virtual collar round trip passed in [Actions run 49997250578](https://github.com/Rexzy2005/L-Pres/actions/runs/49997250578). Review the checks on PR #16 for the current revision.
- Physical firmware: original prototype compatibility is unverified; align to ILMS v1, then verify GPS, configuration and command acknowledgments, and SIM delivery with the actual collar.
