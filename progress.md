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
- The existing Neon project must be authenticated for the Codex workspace link. Live CI verification needs a protected non-production secret. No backend deployment or production migration is in scope. See [Neon infrastructure](docs/18-NEON-INFRASTRUCTURE.md).

## Pending integration

- **Live tracking:** Confirm the device model, transport, and sample telemetry with the hardware team. Verify the latest fix, timestamps, and no-signal behavior with one physical device before expanding the rollout.
- **Production identity and data:** Connect server sessions, role checks, and persistent records. The shipped frontend currently uses browser-local review data and is not ready for real farmer records or credentials.
- **Alerts and recovery:** Connect approved advisory sources and a delivery provider for SMS, push, and account recovery. The UI does not send those messages today; background scheduling and cross-device synchronization still need backend support.
- **Private attachments and operational review:** Connect access-controlled storage and prepare real accounts and site-specific checks before onboarding farmers.

Update this log when a PR ships or a blocker changes. Record the PR, the check or deployment evidence, and the next dependency. Keep feature requirements and detailed contracts in `docs/`.
