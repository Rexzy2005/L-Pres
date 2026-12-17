# L-PRES ILMS MQTT protocol v1

This is the **new ILMS firmware/backend contract**, not a description or verification of deployed Cattle Trace firmware. The schema used by the backend is [hardware_protocol_v1.schema.json](../backend/app/ilms/hardware_protocol_v1.schema.json). Choose its `x-ilms-topic-schemas` definition by the suffix below. Update the codec, schema, examples and CI fixtures together for every protocol change. Do not migrate an existing collar by changing its broker DNS alone.

## Connection and identity

- **Transport:** MQTT over TCP with certificate- and hostname-verified TLS 1.2 or newer, using the authorized EMQX DNS hostname for SNI. The ILMS worker runs MQTT 5. A collar may use MQTT 5 or MQTT 3.1.1 only after proving it implements the v1 JSON, TLS/SNI, authentication, QoS and application acknowledgment contract. Neither version nor TLS/SNI support is assumed for the installed ESP32/A7670E firmware.
- **Wire UID:** the canonical lowercase, hyphenated UTF-8 ASCII UUID returned by the ILMS tracker registry. It is public, stable for that registered tracker, and distinct from the board's serial, IMEI or physical hardware UID. Percent encoding, alternate UUID spellings, wildcards or case folding are not permitted.
- **Broker authentication:** backend uses a dedicated non-admin broker account and stable client ID `ilms-backend` (one active worker per subscription scope). Each collar receives distinct broker credentials, with its UUID as broker username and `ilms-device-<device_uid>` as its client ID. Bind authorization to authenticated username and literal exact-device topic scope; do not trust a free-form client ID. Deny unmatched operations; [EMQX authorization](https://docs.emqx.com/en/cloud/latest/deployments/default_authz.html) describes available enforcement modes.
- **Application authentication:** every inbound frame carries the independent per-device ILMS bearer credential provisioned by the registry. The envelope `device_uid` must exactly match the topic UUID and registry record, the server verifies the credential against that active record, and rejects revoked credentials. The broker password, claim code and application bearer credential are different secrets. The worker never publishes a bearer credential back out. Do not log raw MQTT bytes, allow wildcard diagnostic subscriptions, or forward these messages into a public dashboard or broker trace. Rotate credential material after suspected exposure.

## Topics and MQTT delivery

All paths start with `ilms/v1/devices/{device_uid}/`. Every accepted frame uses QoS 1 and non-retained publication. Backend subscribes only the seven inbound families below; authorized collars may subscribe only to their own two outbound families.

| Suffix | Publisher → subscriber | Meaning |
| --- | --- | --- |
| `telemetry` | Collar → worker | Position; battery percentage or low-battery report |
| `heartbeat` | Collar → worker | GPS validity and optional battery/diagnostic status |
| `events` | Collar → worker | Local geofence event, gate entry/exit, or tamper event |
| `presence` | Collar → worker | Explicit online/offline report |
| `config` | Worker → collar | Desired configuration with version and expiry |
| `config/ack` | Collar → worker | Exact configuration dispatch/version outcome |
| `commands` | Worker → collar | A bounded, expiring, allowlisted action |
| `commands/ack` | Collar → worker | Exact command outcome and result correlation |
| `sms` | Collar → worker | Modem-side SMS state, not necessarily handset delivery |

Use one stable authenticated MQTT client identity per collar and a persistent session where supported. Reconnect using capped exponential delay with jitter on the collar, resubscribe to the exact own command/config topics, and send a fresh heartbeat and online presence. The worker requests a 24-hour broker session; actual broker queue/session expiry and device buffering are finite and require approved configuration. **No Last Will is configured in v1.** A static CONNECT-time Will cannot assert the actual time of an unplanned disconnect; the workspace uses last reported state and freshness, not a fabricated live fix. Send graceful offline presence only when the collar can actually publish it.

## Wire encoding, replay and application outcomes

- Inbound JSON wrapper: `version` is integer 1, `device_uid` is the topic UUID, `credential` is the provisioned 32–120-character URL-safe ILMS device bearer credential, and `body` is the topic-specific object. Outbound wrapper: `version`, `device_uid`, `dispatch_id`, `expires_at`, and `body`. The worker identity and broker ACL protect the outbound path. There is no detached message signature in v1.
- UTF-8 JSON only, maximum 8,192 bytes per application packet, including envelope. Duplicate keys, nonfinite numbers, unknown properties and topic/UID mismatch are rejected. UTC RFC 3339 timestamps such as `2026-12-17T05:00:00Z` are recommended; timestamp offsets are accepted, with up to six fractional digits. Timestamp the original observation, not transmission or reconnection.
- An `event_id` is an immutable identifier per device across event types, 1–100 ASCII characters `A-Z a-z 0-9 . _ : -`; use a durable UUID or a boot-safe counter identity. For buffered events, persist the original ID, timestamp and body, replay QoS 1, and expect duplicates. Do not replay expired observations. The current backend rejects observations more than seven days old or over five minutes ahead. It rejects a conflicting duplicate, does not replace a current fix with an older one, and never infers location from a heartbeat or presence event.
- MQTT PUBACK means broker transport progress only. The worker acknowledges ingress after committed processing or a deliberate permanent rejection; on a transient failure it leaves the packet outstanding for recovery. An ACK does not establish that the front end observed the data. There is no universal per-message application receipt to the collar.
- A collar must match its UID, validate `expires_at` with a trustworthy synchronized clock **before** applying either config or command, and remember completed `dispatch_id` values across power cycles. Reject expired/invalid work; do not restart or send extra SMS on redelivery. Do not lower an already applied configuration version. A positive config ACK proves the specified version was actually applied; a negative ACK has `success:false`. Only the requested version and dispatch ID are accepted, and an old ACK cannot mark a newer desired version applied.
- `request_location` success requires the actual position event first and its ID as `evidence_event_id` in the command ACK; no fabricated fix when GPS is unavailable. `request_status` success references a recorded heartbeat or associated status event first. For `restart`, persist the outstanding dispatch before a controlled reboot and send positive ACK with `restarted:true` only after confirmed reboot and reconnection. A broker PUBACK never proves restart or device acceptance. Do not run unrecognized command strings.
- Modem SMS statuses are `queued`, `submitted`, `delivered`, and `failed`. Report `delivered` only for an actual modem/carrier delivery report; submission is not receipt. Associate each status with stable `message_id` and a separate observation `event_id`. Do not send a full recipient number in status reports. The private device configuration may carry an explicitly approved SMS recipient.

## Example envelopes and bodies

Synthetic values only. Replace `example_device_credential_not_a_live_secret` through approved private device provisioning; never copy it as a real secret. UTC times are illustrative, not test replay timestamps.

Example inbound **position** on the tracker UUID's `telemetry` topic:

```json
{"version":1,"device_uid":"a1000000-0000-4000-8000-000000000001","credential":"example_device_credential_not_a_live_secret","body":{"event_id":"fix-42","observed_at":"2026-12-17T05:00:00Z","kind":"position","latitude":9.91,"longitude":8.89,"accuracy_m":12.5,"battery":78}}
```

Each of the following is an example inbound **body**; wrap it with the same envelope fields and the declared topic. Battery percentage is optional with a position. Missing measurements on heartbeat are not zero values. Positions may additionally include speed_mps (0–150), heading_deg (0 inclusive, 360 exclusive), altitude_m (−1,500 to 10,000), and satellites (0–255).

| Topic suffix / case | Body JSON |
| --- | --- |
| `telemetry`, battery | `{"event_id":"power-5","observed_at":"2026-12-17T05:00:01Z","kind":"battery","battery":78}` |
| `heartbeat`, GPS status | `{"event_id":"status-6","observed_at":"2026-12-17T05:00:02Z","gps_valid":false,"online":true,"battery_percent":78,"battery_voltage":3.9,"satellite_count":2,"wifi_rssi_dbm":null}` |
| `presence` | `{"event_id":"presence-7","observed_at":"2026-12-17T05:00:03Z","online":true}` |
| `events`, local fence crossing | `{"event_id":"zone-8","observed_at":"2026-12-17T05:00:04Z","kind":"local_boundary","fence_id":"b1000000-0000-4000-8000-000000000002","fence_version":3,"transition":"exit","latitude":9.91,"longitude":8.89,"accuracy_m":12,"reported_distance_m":46,"buffered":false}` |
| `events`, gate signal | `{"event_id":"gate-9","observed_at":"2026-12-17T05:00:05Z","kind":"gate-entry"}` |
| `config/ack` | `{"event_id":"config-ack-10","observed_at":"2026-12-17T05:00:06Z","dispatch_id":"c1000000-0000-4000-8000-000000000003","version":4,"success":true}` |
| `commands/ack`, position result | `{"event_id":"command-ack-11","observed_at":"2026-12-17T05:00:07Z","dispatch_id":"d1000000-0000-4000-8000-000000000004","success":true,"evidence_event_id":"fix-42"}` |
| `sms`, modem submission | `{"event_id":"sms-submitted-12","observed_at":"2026-12-17T05:00:08Z","message_id":"sms-job-12","event_type":"boundary_breach","status":"submitted","recipient_last_four":"0123"}` |
| `sms`, delivery report | `{"event_id":"sms-delivered-12","observed_at":"2026-12-17T05:00:09Z","message_id":"sms-job-12","event_type":"boundary_breach","status":"delivered","recipient_last_four":"0123"}` |

Example outbound **configuration** on `config`:

```json
{
  "version":1,
  "device_uid":"a1000000-0000-4000-8000-000000000001",
  "dispatch_id":"c1000000-0000-4000-8000-000000000003",
  "expires_at":"2026-12-17T05:03:00Z",
  "body":{
    "version":4,
    "settings":{"reporting_interval_seconds":60,"heartbeat_interval_seconds":120},
    "notifications":{"sms_enabled":false,"recipient":null,"sms_on_breach":true,"sms_on_return":false,"sms_on_low_battery":true,"sms_on_gps_loss":false,"sms_retry_limit":0,"sms_retry_interval_seconds":60,"sms_daily_limit":5},
    "geofence":{"type":"circle","id":"b1000000-0000-4000-8000-000000000002","version":3,"name":"North field","enabled":true,"tolerance_m":15,"confirm_fixes":3,"center_lat":9.91,"center_lon":8.89,"radius_m":140}
  }
}
```

When no device settings were saved, settings may be an empty object; otherwise both intervals are present. Notification settings contain only explicitly configured, recognized keys and may be empty. An empty settings object means no new interval settings, not invented firmware defaults. A null geofence removes the active assignment. Polygon configuration uses type `polygon` and a single simple closed GeoJSON exterior ring under `boundary`, with coordinate order `[longitude, latitude]`, at most 100 unique vertices, and no holes. The central geometry service performs final topology validation. The local event must reference the matching fence ID/version and include the observed coordinates. Local comparison and cloud reconciliation remain distinct so one crossing does not count twice.

Example outbound **command** on `commands`:

```json
{"version":1,"device_uid":"a1000000-0000-4000-8000-000000000001","dispatch_id":"d1000000-0000-4000-8000-000000000004","expires_at":"2026-12-17T05:03:00Z","body":{"kind":"request_location"}}
```

## Operational setup and firmware acceptance

Use the [worker configuration template](../backend/hardware.env.example) and [worker runbook](20-NATIVE-HARDWARE-WORKER.md). Keep `HARDWARE_INTEGRATION_ENABLED=false` during an unverified deployment. Enable only after supplying the authorized EMQX host, valid trust roots, distinct broker principals, provisioned ILMS bearer credentials, and staged virtual/physical acceptance. Default protocol module is `app.ilms.hardware_protocol_v1` with contract ID `ilms-v1` and fixed prefix `ilms/v1`. Canonical topic families are generated; optional `MQTT_*_TOPIC` settings may disable a family by an explicit empty value, but cannot silently rename canonical v1 topics. Broker credentials belong on the dedicated worker, not the frontend or API web process.

The existing collar firmware must be checked and, if necessary, updated by its authorized maintainer for verified TLS/SNI and CA management, MQTT/session/QoS behavior, per-device credentials, strict UTF-8 JSON and size limits, RTC synchronization, persistent ordered buffering, online/presence behavior, expiry and replay protection, exact ACK/event correlation, local geofence semantics and actual modem SMS receipts. Test one bench collar, an offline/reconnect sequence, duplicate delivery, two-collar isolation and actual command/config application against staging before claiming compatibility. No broker provisioning, physical flashing or production activation is performed by this implementation.
