# ILMS implementation status

The fork's earlier standalone /ilms demonstration is removed by this replacement. ILMS is the public product at `/`. The existing Next.js app now enters the connected ILMS workspaces through `/login`, `/register`, and `/onboarding`. This section records the shipped frontend baseline; see server implementation below. Existing poultry data and API routes are retained. Legacy routes are not part of the ILMS navigation.

| Area | Implemented for review |
|---|---|
| Public and identity | Institutional branding and authorized imagery, login, registration, role-specific onboarding and account profiles, scoped institutional invitations |
| Livestock | Multi-species groups/individuals, identification, activity records, finance and partial settlement, feed stock, history/corrections, individual and group custody handoffs with recipient approval, and farmer CSV |
| Crop and market | Crop by-products, manure, livestock availability, requests, reservations and outcomes, listing photos and contextual communication |
| Health and extension | Illness reports, priority flags, professional review/referral, advisory approval/publication/acknowledgment, assigned farmers and scoped requests, visits and outcomes |
| Tracking | Registered device association and reassignment, location history on an interactive coordinate view, private owner/authorized officer access, missing incidents and resolution |
| L-PRES operations | Role-aware workspaces, farmer verification references, extension assignments, alerts, governance and audit; in-app vaccination reminders are checked when the workspace opens |

Review data and actions use a temporary browser adapter. Browser authorization is for the review only, not a server security boundary. Do not use live credentials, institutional information, actual livestock locations or real farmer records. Browser activity is not synchronized between separate devices. Institutional accounts require an authorized bootstrap account or review fixtures provisioned outside the product interface.

Before production: connect the existing frontend to the authorized server API, verify scoped operational onboarding, and activate only approved external providers. For physical GPS acceptance, map the actual device transport to the normalized server gateway and verify a real fix and loss-of-signal behavior. No device communications, diagnosis, official data feed, external messages or payments are executed by this code.

The follow-up frontend pass adds account recovery and preferences, veterinary approval and directory screens, assisted onboarding and field tasks, the staff registry and organization/complaint workflows, incident timelines and conditional safe zones, contextual attachments, activity links, and expanded reports. External service activation and production enforcement remain separate. See [screen-to-service handoff](17-FRONTEND-BACKEND-HANDOFF.md).

Verification runs only in GitHub Actions. CI covers TypeScript, domain and legacy regression suites, production build and browser entry-point checks; look at the PR's checks for the result on the current commit.

The live workspace home, when `NEXT_PUBLIC_ILMS_LIVE` is enabled, loads `GET /workspace/summary`. That response is the full authorized aggregate, and a failed load does not display zeroes or a clear queue. Messages are unread conversation messages. PostgreSQL comparison for every operational role, plus mobile and desktop screenshots, runs in the live workspace GitHub Actions workflow. This paragraph does not record that workflow as passed until the run for the summary commit is green. The browser-local review workspace is still the default frontend CI path and is not yet removed.


## Server implementation branch

The existing frontend remains unchanged while the backend is built against this contract. See [progress.md](../progress.md#backend-delivery-on-featilms-complete-backend) for milestone status. PostgreSQL CI includes fresh initialization and a simulated legacy upgrade. Production rendering, live Neon migrations, actual device telemetry and provider delivery are not verified by those checks.


The backend implementation includes persisted statement and application data, stored identity and scope, health case and official alert lifecycles, marketplace transactions, GPS security, private files, scoped reporting and durable communications. See the [actual endpoint matrix](10-API-DOCUMENTATION.md) and [CI approach](13-TESTING-AND-QUALITY-ASSURANCE.md). [GitHub Actions](https://github.com/Rexzy2005/L-Pres/actions/runs/49976462884) passed fresh and legacy-upgrade PostgreSQL jobs on implementation commit `27d7cc4`. Each ran 25 backend tests; the fresh job also passed 60 configuration and legacy checks. Review current PR checks for any later code changes. Production onboarding, external delivery and actual hardware verification are not covered by this result.
