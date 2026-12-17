# ILMS tracking and livestock security contract

This is ILMS's normalized HTTPS gateway interface, **not a confirmed physical tracker protocol**. A device vendor, approved gateway, or firmware adapter must map its supported signals to this contract. No physical device or provider is configured or verified by this change. Use only isolated synthetic fixtures for CI and development.

## Provisioning and association

All routes below live under the ILMS API namespace, starting at `/tracking`.

1. A district-authorized administrator registers a device at `POST /devices` with `farm_id`, a unique vendor serial, and its independently known `capabilities` (any of `coordinates`, `battery`, `site-events`, `connectivity`, `tamper`, `boundary`). An optional `stale_after_seconds` is a deployment setting based on actual device observations, not a default physical reporting rate. Registration returns a one-time `ingest_token` and begins in `pending`. The credential is a random per-device secret; only its digest persists. Give it privately to the device/gateway, not to the browser app.
2. The authorized administrator sets `active` at `PUT /devices/{device_id}/status`. `suspended` prevents all ingestion and `revoked` permanently closes the association and credential. Rotation at `POST /devices/{device_id}/credential` invalidates the previous token immediately.
3. The owning farmer associates the enrolled device at `PUT /devices/{device_id}/association` with an active individually identified `animal_id`, or with a permitted `site_name` for a site-event-capable device. A public serial cannot claim a device. Detaching closes, but does not erase, the active historical association. Sold, lost, and transferred animals cannot retain a live pairing. Animal associations are not inherited through a livestock sale or transfer.

## Bounded, authenticated normalization

Send `POST /devices/{device_id}/telemetry` over TLS with the device's own `Authorization: Bearer <ingest_token>` and `Content-Type: application/json`. Configure trusted TLS termination and do not expose an unencrypted origin to devices. The server accepts at most 8 KiB of JSON per request and applies a per-device HTTP rate safety budget. For example, **fictional payload; do not send these coordinates to production**:

```json
{
  "event_id": "fixture-001",
  "kind": "position",
  "observed_at": "2026-12-17T11:00:00Z",
  "latitude": 9.8,
  "longitude": 8.9,
  "accuracy_m": 12,
  "battery": 55
}
```

- `observed_at` carries an explicit timezone. `received_at` is assigned by ILMS. The ingestion policy allows up to seven days of delayed history and up to five minutes of forward clock skew. These offsets are server policies, not firmware promises.
- An immutable `event_id` is unique per device. An exact retry returns the original cursor; a different valid payload with that ID gives `409`. Device authorization is reevaluated even for retries.
- Coordinate events require both bounded coordinates; `accuracy_m` is optional and cannot be negative. `battery` is allowed only if configured, and an explicit battery event requires its value. Event kinds are `position`, `battery`, `battery-low`, `gate-entry`, `gate-exit`, `offline`, `reconnected`, `tamper`, and `boundary-exit`. Gate events require a site, and a site event is not treated as an animal position. Device-originated boundaries and server-evaluated safe zones remain distinct.
- The stored association is the one applicable when the event was observed. A delayed event cannot replace a newer valid position or move a previous animal's history to a new one. Live alert notifications are coalesced and do not contain coordinates.
- `PUT /devices/{device_id}/safe-zone` configures one circular server-evaluated safe zone for a coordinate-enabled tracker. Exits are derived only from newer fixes confidently inside then outside, using the reported accuracy; missing or overlapping accuracy won't trigger a zone-exit alert. An unusual movement signal is not verified theft.

## UI integration

Retrieve the current pairing and timestamped latest point through `GET /devices/{device_id}/latest`. Use `GET /devices/{device_id}/history?before=...` for older event pages. For live update distribution poll `GET /devices/{device_id}/updates?after=<last_cursor>` at a bounded interval, drain pages while `more` is true, and retain the cursor across connection restarts. The cursor is durable and the device is authorized again on each poll. No database changefeed, frontend Neon credential, or in-process event bus is required. The initial snapshot includes a cursor; retrieve a new snapshot following an association change. A last-known fix is not proof of present animal whereabouts. Unknown capabilities or stale/offline states must be shown as such.

The live workspace reads metadata-only farm choices from `GET /farms` (owner, assigned security officer, or district-authorized administration). `GET /farms/{farm_id}/security-grants` is an authorized admin-only directory of eligible and assigned security officers in that farm's district. Neither inventory discovery endpoint includes coordinates.

Only an owning farmer or district-authorized livestock security officer with a current farm-specific precise grant may read positions, locations, geofences, or movement history. The administrator's `metadata_only` inventory does not have precise tracking access. An officer's incident review grant can be non-precise. Grant and revocation are auditable; responses containing tracking information are marked `Cache-Control: no-store`.

Farmers report missing livestock or suspected theft at `POST /incidents`; incidence with unresolved status blocks affected market availability, not the ownership inventory count. The owner and properly assigned officers may use `GET /incidents/{id}` for history. Officer review, follow-up, confirmed theft with a record of the decision, confirmed loss, recovery, and authorized reopening are explicit `PATCH /incidents/{id}` actions. Confirmed permanent loss adjusts inventory exactly once with a canonical farm record linked to the incident; ordinary recovery does not add animals back. A closed unresolved case remains excluded from new sale availability. Restoring prior market listings after recovery requires farmer review rather than automatically reopening old reservations.
