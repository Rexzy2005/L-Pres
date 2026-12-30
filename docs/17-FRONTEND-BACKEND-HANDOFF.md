# ILMS screen-to-service handoff

The live build uses a same-origin Next.js gateway and the [FastAPI endpoint matrix](10-API-DOCUMENTATION.md). It does not import browser-local fixtures. The table retains the earlier review adapter names for comparison, not as live authorization rules. Deployment is a separate [controlled handover](17-DEPLOYMENT-AND-HANDOVER.md).

| Screen group | Product routes | Review adapter or operation surface | Server boundary |
| --- | --- | --- | --- |
| Access and credentials | `/login`, `/register`, `/invite`, `/onboarding`, `/forgot-password`, `/reset-password`, `/account/security`, `/account/settings` | `ilmsAuth`; recovery initiation and completion, account and preferences, verified reset code, password change, session revocation | Real identities and sessions, approved delivery provider, rate limits, one-time recovery grants, staff invitation and revocation |
| Farm and reporting | `/workspace/livestock`, `/workspace/records`, `/workspace/finance`, `/workspace/reports`, `/workspace/institutional-reports` | `livestock:`, `custody.`, report operations | Ownership, transaction integrity, per-record evidence verification, report provenance, scoped server exports |
| Health and field services | `/workspace/health`, `/workspace/advisories`, `/workspace/vet-directory`, `/workspace/support`, `/workspace/field-activity` | `ops.` | Authorized assignments and approvals, vetted directory data, private attachment storage, immutable activity and decision history |
| Staff and regulated market | `/workspace/registry`, `/workspace/access`, `/workspace/organizations`, `/workspace/complaints`, `/workspace/market`, `/workspace/exchange` | `staff.`, `trade.`, institutional access commands | Scope checks against stored relationships, organization approval, permissions, inventory/reservation consistency, audit events |
| Tracking and livestock security | `/workspace/tracking` | Device association, capability-gated boundaries and event views, incident updates/reopening/outcomes | Approved hardware protocol and sample payloads, authenticated telemetry ingress, authorized device scope, deduplication, event timestamps, latest-fix freshness |
| Communications | `/workspace/messages`, `/workspace/notifications` | `conversation.send`, `conversation.read`, `notifications.read-all`, per-item read, category preferences | Thread membership and private attachment access, structured event references, delivery and retries, optional approved SMS worker, no push or email delivery |

## Operational boundary

1. `NEXT_PUBLIC_ILMS_LIVE=true` selects server identity and workspaces. The gateway allows specific methods and paths, checks origin, uses HTTP-only cookies, rotates credentials and returns only approved error guidance. The API rechecks roles, active assignments and ownership on every operation.
2. Separate farm registration from profile changes. Where several holdings are active, require the user to choose one. Record links resolve the actual holding. Named, searchable selectors use scoped data, not free-text UUIDs.
3. Dashboard alerts, notification links and conversation links identify a resource but confer no permission. Invalid, stale and unauthorized links must not show unrelated details. A failed load remains distinct from a zero or empty result.
4. Do not infer delivery from queue status, a fresh position from a stale tracker, or successful persistence from client state. Retain unchanged illness and support submissions for an in-form retry. There is no general offline write queue.

## Review and scope

- The dashboard has a pinned header, independently scrolling content, and a viewport-height navigation rail whose scrollbar is visually hidden. The mobile menu, bottom navigation and custom keyboard-accessible selects remain interactive.
- CI tests use disposable services. Recovery and optional notification SMS are separate. Private files and physical devices require independent acceptance. A scheduled worker is not installed by the web service.
- `/support` provides account recovery and correction guidance. `/workspace/support` is the authenticated extension workflow. Do not ask for passwords or one-time codes.
- Verify with the PR's GitHub Actions run. No local dependency installation, build, or test is required. Browser coverage exercises onboarding, scoped health review, fixed-shell scrolling, attachments/deep links and account recovery. Domain tests cover privileged decisions and invalid state transitions.

## Separate farmer pilot: profile, registry, records

The preview-only `/farmer-preview` surface is also the destination for `/login`, `/register`, `/onboarding`, and the farmer workspace entry points on the pilot branch. `LPRES_FARMER_PILOT=enabled` is scoped to that Vercel preview branch and the route refuses production. The live Vercel frontend is not changed or promoted. The preview intentionally omits unconnected operational screens.

The same-origin Next route validates each supported operation and forwards it to known FastAPI paths. Access and rotating refresh credentials are HTTP-only cookies scoped to the route; the browser doesn't receive or store bearer tokens. Cross-origin writes are denied and the backend remains authoritative for farm ownership. Registration, onboarding and database writes made directly in the Vercel preview are real, not seeded data.

GitHub Actions independently checks preview-disabled 404, mobile width, synthetic registration, saving and reading from a second browser context, unrelated farmer isolation, and sign-out. CI uses PostgreSQL on its own runner, not the deployed database. Do not use production fixtures for the CI browser test.
