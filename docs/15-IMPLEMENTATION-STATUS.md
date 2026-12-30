# ILMS implementation status

The fork's earlier standalone /ilms demonstration is removed by this replacement. ILMS is the public product at `/`. The existing Next.js app now enters the connected ILMS workspaces through `/login`, `/register`, and `/onboarding`. This section records the shipped frontend baseline; see server implementation below. Existing poultry data and API routes are retained. Legacy routes are not part of the ILMS navigation.

| Area | Implemented for review |
|---|---|
| Public and identity | Full-bleed six-photo homepage slideshow with keyboard and playback controls, role guide, photographic market hero and categories, filtered grid, list and detail views with labeled category examples instead of seller images, request handoff, login, registration, role-specific onboarding and account profiles, scoped institutional invitations |
| Livestock | Multi-species groups/individuals, identification, activity records, finance and partial settlement, feed stock, history/corrections, individual and group custody handoffs with recipient approval, and farmer CSV |
| Crop and market | Crop by-products, manure, livestock availability, requests, reservations and outcomes, listing photos and contextual communication |
| Health and extension | Illness reports, priority flags, professional review/referral, advisory approval/publication/acknowledgment, assigned farmers and scoped requests, visits and outcomes |
| Tracking | Registered device association and reassignment, location history on an interactive coordinate view, private owner/authorized officer access, missing incidents and resolution |
| L-PRES operations | Role-aware workspaces, farmer verification references, extension assignments, alerts, governance and audit; in-app vaccination reminders are checked when the workspace opens |

## Connected release candidate

- With `NEXT_PUBLIC_ILMS_LIVE=true` the workspace and account pages use the same-origin session gateway. Vercel production requires this exact build setting. Review mode is browser-local and must contain only synthetic records. The preview-only farmer pilot is separate and can persist real writes.
- First-farm onboarding and the registry share one transaction. Repeated setup never rewrites an existing holding. Multi-farm actions require a specific farm. Record and attention links open the referenced item subject to server authorization.
- Home separates priority work, upcoming vaccine follow-ups, all-time farm finances and recent records. Bounded lists do not truncate totals. A failed load is not an empty queue. Messages count unread conversation entries, not notifications. Tracker age uses the current association, not a previous animal.
- Farmer verification, district participant selection, case messages, professional review, support resolution, field logs and advisory publication use scoped server operations. Health, extension and market specialists see district metrics. Supervisor exports are grouped. Owner exports support bounded row ranges.
- In-app notifications are independent of optional external transport. The opt-in SMS command requires a verified phone and an approved service. A provider acceptance is not proof of delivery. No scheduler or third-party service is provisioned by this code.

## What is not certified

GitHub Actions checks isolated systems, not a production deployment. Approval, staff onboarding, recovery and private file acceptance, restoration, monitoring, a physical tracker trial and any outbound message service require separate evidence. See [deployment and handover](17-DEPLOYMENT-AND-HANDOVER.md), [API matrix](10-API-DOCUMENTATION.md), [verification](13-TESTING-AND-QUALITY-ASSURANCE.md) and [progress](../progress.md).
