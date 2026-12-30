# L-PRES progress

Last updated: 30 December 2026 (WAT)

## Photographic homepage and marketplace

[Draft PR #21](https://github.com/Rexzy2005/L-Pres/pull/21) builds on `fa22347`. Following design feedback, the original six photos again fill the homepage hero. The earlier static arch and four marketplace drawings were removed. The slideshow has no counter, divider, thumbnail frames or visible border. Use the arrows, playback control or topic buttons. Reduced motion starts paused. Keyboard entry and manual selection stop playback until Play is selected.

- The [site rule](docs/06-UI-UX-GUIDELINES.md#5-spacing-and-layout) applies to public, account and signed-in screens. Use spacing and tone, real photography, plain punctuation and meaningful text instead of em dash placeholders. Preserve visible keyboard focus.
- The farm tools and role guide use field photographs. The marketplace pairs an existing herder background with [local category photos](docs/ILMS-EXCHANGE-MEDIA.md) across grid, list and detail views. Photos are labeled as examples, not seller uploads. The detail return link preserves the validated filter and page. No new inventory, API, access or schema changes.
- [Hosted review](https://github.com/Rexzy2005/L-Pres/pull/21/checks): the public browser workflow covers automatic and manual playback, all six crops, reduced motion, menu, role and category links at four widths. The live suite uses isolated listings to check category labels, photo sources, responsive views and the existing buyer handoff. The [first photographic review](https://github.com/Rexzy2005/L-Pres/actions/runs/52814248951) and [live marketplace checks](https://github.com/Rexzy2005/L-Pres/actions/runs/52814249081) passed on `34209ff`. Screenshot inspection led to a single-row phone action layout, clearer header crops and corrected portrait alt text. Use the most recent artifacts.

## Merged: previous public landing experience

[PR #20](https://github.com/Rexzy2005/L-Pres/pull/20) merged as `fa22347` on 30 December 2026. The original photo set remains in #21 with revised controls and layouts. No production changes, new packages, API contracts, personal data or schema updates.

- The home route uses the existing Plateau photography, crest and six stories. It adds direct story selection, a compact phone menu, a visible marketplace shortcut, accessible playback and a motion-sensitive layout.
- Added public category links from the marketplace guide, farmer registration and invitation paths from five role descriptions, and a support link in the public footer. There is no public sign-up for staff or partner privileges.
- Hosted verification: [landing Chromium](https://github.com/Rexzy2005/L-Pres/actions/runs/52762775817), [frontend](https://github.com/Rexzy2005/L-Pres/actions/runs/52762775732) and [PostgreSQL browser](https://github.com/Rexzy2005/L-Pres/actions/runs/52762775670) passed for `e235f1e`. Full-page screenshots were inspected at 390, 768 and 1440 px. Follow-up: keyboard-entry pause, tracker crop and short-screen checks at 320 px. See the [current review checks](https://github.com/Rexzy2005/L-Pres/pull/20/checks) for the tested revision.

## Merged: operational delivery

[PR #19](https://github.com/Rexzy2005/L-Pres/pull/19) merged as `13f1f6e` on 30 December 2026. This is a source merge, not confirmation of a production deployment.

- Connected first-holding setup, explicit farm selection, paged animal and participant choices, safe retry behavior, record links, role-specific queues, specialist metrics and scoped CSV ranges. Verification and correction decisions are separated. Closed extension requests no longer count as waiting.
- Prioritized mobile actions and urgent cases, readable all-time amounts, recent and upcoming records, tracker age per current pairing, support contact, message links and clear failed-load states. Hosted production builds reject review mode.
- Added the opt-in [notification worker](docs/20-NOTIFICATION-DELIVERY.md), read-only [operations status](docs/21-OPERATIONS-STATUS.md) and [release checklist](docs/17-DEPLOYMENT-AND-HANDOVER.md). No new schema revision, paid provider, operational seed, scheduled job or production deployment in this change.

**Evidence:** all six PR workflows passed on `2b48c2b`. [PostgreSQL CI](https://github.com/Rexzy2005/L-Pres/actions/runs/52714176139) passed 51 ILMS tests each on a fresh database and a legacy upgrade, plus 60 existing tests and two subtests in the fresh workflow. [Live Chromium](https://github.com/Rexzy2005/L-Pres/actions/runs/52714176052) passed the six-session handoff, error handling, 202-animal lookup, owner CSV row 2,001 and grouped supervisor download. The screenshots prompted a follow-up for wrapped selector text and required labels. Check the [current revision](https://github.com/Rexzy2005/L-Pres/pull/19/checks) for those changes and the stale-verification guard.

**Next gate:** technical and institutional review. Prove restore, account administration, privacy and support, authorized origin and storage, recovery and any advertised provider or tracker capabilities before admitting operational records. Hosting, migration, hardware and production approvals remain independent of this branch.

## Historical: production transformation

Local `main` was fast-forwarded to `e969c4b` (public marketplace, PR #15) before this work. The competition prototype is being consolidated into one operational product. This branch does not remove the review workspace yet: default frontend CI still signs in through browser-local review accounts. Live mode remains the operational path when `NEXT_PUBLIC_ILMS_LIVE` is enabled.

Done on this branch:

- The live workspace home reads one `GET /workspace/summary`. The backend aggregates the full authorized scope: every owned livestock farm, both granted security farms, and every assigned local government area. The client does not turn a failed request into zeroes, and it does not reload that summary when the notification bell polls.
- Messages on the home screen are unread conversation messages. Unread notifications stay on the bell.
- The period label is "Current records and every recorded amount. Not limited to today."
- Workspace surfaces stay square and borderless, with a visible focus outline. Icons remain Lucide.
- Authenticated checks compare those figures with PostgreSQL for livestock farmers, crop farmers, market partners, extension workers, health officers, supervisors, value-chain officers, coordinators, security officers and administrators. Browser screenshots for each role are uploaded by the live workspace workflow. Record the run URL here only after that workflow passes.

Open pull requests were not merged or closed:

| PR | Disposition |
| --- | --- |
| [#16](https://github.com/Rexzy2005/L-Pres/pull/16) Native collar tracking | Keep for a later hardware review. Not merged in this change. |
| [#17](https://github.com/Rexzy2005/L-Pres/pull/17) Seeded accounts on the existing sign-in | Do not carry presentation routing into the production product. Left open. |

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
