# ILMS farm, ledger and report API handoff

Scope: new PostgreSQL ILMS records beside the preserved poultry tables. All paths below are relative to the ILMS router's API prefix. The server derives roles, ownership, assignment and district from its authenticated identity and database; never submit a role or user ID to choose your own scope.

| Screen | Read | Write |
| --- | --- | --- |
| Onboarding, farm settings | `GET /species`, `GET /farms`, `GET /farms/{farm_id}` | `POST /farms`, `PATCH /farms/{farm_id}` |
| Livestock registry | `GET /animals` (farm, district, species, status, search, pagination), `GET /animals/{id}`, identifier history | `POST /farms/{farm_id}/animals` |
| Farm operations and feed | `GET /farms/{farm_id}/records` and `/feed-stock` | `POST` to those resources, and `POST /records/{id}/corrections` |
| Finance | `GET /farms/{farm_id}/finance`, `GET /finance/{entry_id}/settlements` | `POST /finance/{entry_id}/settlements`, including audited decreases as corrections; never a payment rail |
| Custody | `GET /farms/{farm_id}/custody` | `POST /farms/{farm_id}/custody/receiving-code`, `POST /farms/{farm_id}/custody`, `POST /custody/{id}/decision` |
| Extension farm assignment | Assigned worker can read the farm and log permitted activities | Coordinator `PUT /farms/{farm_id}/extension-assignments/{user_id}` |
| Farm and institutional reports | `GET /reports/{kind}`, `GET /reports/{kind}/export` | Authorized supervisor `POST /records/{id}/evidence`; exports audit the actor and selected scope/filter/page |

Conventions:

- Canonical species and activity keys are lowercase snake case. UI labels are mapped through reference data and operation adapters. UUIDs are opaque identifiers.
- Consequential record-writing requests take an `idempotency_key`; retry the exact same payload and key for retry after a dropped response. A changed request with the same key is rejected.
- An assigned extension worker can use the same validated activity endpoint only for permitted non-financial observations with a `consent_reference`. The server records the authenticated worker, the farm owner through the record relationship, and the consent reference.
- API accepts decimal strings for naira and stock quantities to preserve precision. Use the string representation of response decimals when rendering or re-submitting exact values.
- For verified evidence, a specific correction revision is reviewed; profile verification is not record verification. New corrections and settlements can invalidate the verified badge. Institutional endpoints report aggregate counts/metrics and do not expose raw record notes, attachment contents, or individually identified livestock.
- Available inventory excludes inactive individuals; group population combines unidentified headcount and active identified members without duplication. Custody receipts transfer eligible stock and end former device pairings for individual transfers without deleting history.
- Reports accept `farm_id` for owner reports; institution scope requires supervisor and can filter `district`, `species`, `start`, `end`, and `evidence`. `offset`/`limit` apply to records (or aggregate rows) within the report. Inventory totals are current snapshots, not reconstructed historical balances. CSV identifies its page bounds.
