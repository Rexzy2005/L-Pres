# ILMS screen-to-service handoff

The deployed product routes still run against the browser-backed adapters. The table names operations in those adapters. Use the [server endpoint matrix](10-API-DOCUMENTATION.md) for equivalence and handoff changes. Keep the screens and replace adapters when the backend is ready. Use synthetic data until server enforcement, persistence and delivery have been verified.

| Screen group | Product routes | Adapter or operation surface | Server boundary |
| --- | --- | --- | --- |
| Access and credentials | `/login`, `/register`, `/invite`, `/onboarding`, `/forgot-password`, `/reset-password`, `/account/security`, `/account/settings` | `ilmsAuth`; recovery initiation and completion, account and preferences, verified reset code, password change, session revocation | Real identities and sessions, approved delivery provider, rate limits, one-time recovery grants, staff invitation and revocation |
| Farm and reporting | `/workspace/livestock`, `/workspace/records`, `/workspace/finance`, `/workspace/reports`, `/workspace/institutional-reports` | `livestock:`, `custody.`, report operations | Ownership, transaction integrity, per-record evidence verification, report provenance, scoped server exports |
| Health and field services | `/workspace/health`, `/workspace/advisories`, `/workspace/vet-directory`, `/workspace/support`, `/workspace/field-activity` | `ops.` | Authorized assignments and approvals, vetted directory data, private attachment storage, immutable activity and decision history |
| Staff and regulated market | `/workspace/registry`, `/workspace/access`, `/workspace/organizations`, `/workspace/complaints`, `/workspace/market`, `/workspace/exchange` | `staff.`, `trade.`, institutional access commands | Scope checks against stored relationships, organization approval, permissions, inventory/reservation consistency, audit events |
| Tracking and livestock security | `/workspace/tracking` | Device association, capability-gated boundaries and event views, incident updates/reopening/outcomes | Approved hardware protocol and sample payloads, authenticated telemetry ingress, authorized device scope, deduplication, event timestamps, latest-fix freshness |
| Communications | `/workspace/messages`, `/workspace/notifications` | `conversation.send`, `conversation.read`, `notifications.read-all`, per-item read, category preferences | Thread membership and private attachment access, structured event references, delivery and retries, background scheduling, opted-in SMS/push |

## Integration order

1. **Identity:** connect authorized server sessions and the scoped workspace read/write API. Return a server-created identity; never trust role or scope from browser storage.
2. **GPS:** obtain the tracker model and transport contract. Prove one physical device can send valid positions and that no signal shows the last timestamp, not a fresh location. Only enable events the device can provide.
3. **Persistence:** substitute authorized API clients for operations, keeping the existing screens and action semantics. Perform multi-record mutations on the server.
4. **Delivery and documents:** move attachments to private storage; validate content and enforce per-resource access. Add the approved password reset transport, reminders and optional external alerts. Keep provider secrets out of the client.

## Review and scope

- The dashboard has a pinned header, independently scrolling content, and a viewport-height navigation rail whose scrollbar is visually hidden. The mobile menu, bottom navigation and custom keyboard-accessible selects remain interactive.
- Recovery can be exercised with the injected test delivery adapter on localhost during GitHub Actions. A deployed frontend does not send recovery SMS. There is no live GPS connection or provider delivery. Browser persistence is only for synthetic review.
- In-app reminders evaluate while an eligible user opens or uses the app. Closed-browser scheduling requires a backend job and delivery transport.
- Verify with the PR's GitHub Actions run. No local dependency installation, build, or test is required. Browser coverage exercises onboarding, scoped health review, fixed-shell scrolling, attachments/deep links and account recovery. Domain tests cover privileged decisions and invalid state transitions.

## Preview cutover: farmer profile, registry, records

The preview-only `/farmer-preview` surface is also the destination for `/login`, `/register`, `/onboarding`, and the farmer workspace entry points on the pilot branch. `LPRES_FARMER_PILOT=enabled` is scoped to that Vercel preview branch and the route refuses production. The live Vercel frontend is not changed or promoted. The preview intentionally omits unconnected operational screens.

The same-origin Next route validates each supported operation and forwards it to known FastAPI paths. Access and rotating refresh credentials are HTTP-only cookies scoped to the route; the browser doesn't receive or store bearer tokens. Cross-origin writes are denied and the backend remains authoritative for farm ownership. Registration, onboarding and database writes made directly in the Vercel preview are real, not seeded data.

GitHub Actions independently checks preview-disabled 404, mobile width, synthetic registration, saving and reading from a second browser context, unrelated farmer isolation, and sign-out. CI uses PostgreSQL on its own runner, not the deployed database. Do not use production fixtures for the CI browser test.
