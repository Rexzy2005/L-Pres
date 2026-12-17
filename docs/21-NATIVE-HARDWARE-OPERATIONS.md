# ILMS native collar integration

The new path belongs to L-PRES: one FastAPI codebase, the existing ILMS
identity and tracker/animal/farm records, the L-PRES Render API, a separately
supervised MQTT worker, and the same Neon project. No Supabase runtime is used.
The existing public exchange and live workspaces are unchanged.

## Configure and verify, in this order

1. Review the branch and its Actions runs. PostgreSQL migration order is
   `0014_ilms_public_market` → `0015_ilms_geofence` →
   `0016_ilms_hardware_registry` → `0017_ilms_hardware`.
   Test upgrade in an isolated branch. Neon supports PostGIS where the
   extension and role allow installation; without it, bounded geometry can
   still use the portable calculation. Do not apply changes to production
   until the owner approves the protected GitHub Actions migration. Use the
   project's approved backup and restore process and a migration role distinct
   from the runtime role where provisioned.
2. Keep the existing L-PRES API service and its secret environment intact. Its
   command is `uvicorn app.main:app --host 0.0.0.0 --port $PORT --workers 1 --proxy-headers`;
   `/ready` checks the database and exact migration head. Do not apply the
   unrelated root JARI blueprint. Configure the worker separately per
   [worker operations](20-NATIVE-HARDWARE-WORKER.md), using the same ILMS server
   environment, database and app secret. No live worker or extra billing is
   authorized by this PR.
3. Before enabling dispatch, obtain the actual broker hostname, TLS trust
   requirements, MQTT client protocol/version, exact topics and QoS,
   credential issuance and ACL rules for each device and the worker, and
   firmware samples for heartbeat, telemetry, config, commands, ACKs, local
   boundary events and SMS receipts. The project also needs the approved
   test collar and SIM. Do not use a fallback topic, the prior project
   credentials, or synthetic tracker IDs in production.
4. Write and review the firmware-specific codec that translates those payloads
   to the internal ILMS model below. An environment variable cannot fill in
   a missing codec. Pin its reviewed contract id in API and worker config.
   Keep credentials in server/worker secret configuration or in the authorized
   hardware provisioning process, never in the browser or repository.
5. Provision each physical collar once through the scoped ILMS admin route.
   Give the owner the one-time claim data through a private channel and the
   physical tracker its separate ingestion secret. Claim, activate, and pair
   it to an individually registered animal. Check that out-of-scope users
   cannot see coordinates, fence geometry or the SMS phone number.
6. In a supervised field test, verify actual TLS/MQTT authentication, current
   and stale GPS, the trace after unpairing/re-pairing, config versions and
   device ACKs, request-location/status correlation, circle and polygon
   crossings, deliberately buffered events, and a consented modem SMS to an
   approved test number. Broker acceptance, firmware execution, SMS submission,
   and modem-reported delivery are four distinct observations. Document
   timestamped evidence before advertising live coverage.

## Internal contract (not the collar's firmware format)

The reviewed server codec returns
`{device_id, credential, type, body}`. The id is the canonical tracker UUID
and the credential is independently verified against its current digest.
A label, serial, MQTT topic or broker client name alone cannot authenticate a
device. The decoder must supply trusted subscriber-side device mapping rather
than trust a UUID or identity supplied by an arbitrary topic publisher.

All observations need a timestamp with offset and a stable event id.
`telemetry` uses the existing ILMS tracking gateway schema. `device_status`
supports explicitly reported GPS validity, online status, battery percentage/
voltage, Wi-Fi RSSI and satellite count; absent data is not synthesized.
`config_ack` names the dispatch and version; `command_ack` names the dispatch
and requires corresponding stored result evidence for location/status, or a
verified restart result (never publication alone). The codec must pass
correlated status/position before the corresponding ACK.
`local_boundary` includes fence id/version, transition, position/accuracy and
whether it was buffered. `sms_receipt` contains the modem message identity,
event type, status and at most the last four digits. Reject unknown fields and
do not log raw payloads or secrets.

Settings/read state are private and no-store. Save → queued → published →
acknowledged outcome is durable; the displayed applied version changes only
on an authenticated matching ACK. Restart is allowlisted and never retried
automatically after ambiguous publication. The worker leases jobs before making
network requests, uses bounded retries for safe jobs, and updates only the
attempt it owns. GPS history remains on its original animal assignment.
Bounded per-device cursor polling is used instead of broadcasting locations
through a public topic. Safe-zone transitions are signals to review, not
automatically classified as theft.

The dashboard uses the same farmer workspace. Claim and pairing, private
last-known fixes, safe zones, status requests, preferences and alerts fit
phone layouts. Unsupported or unconfigured device actions are disabled. Direct
collar SMS is opt-in in server configuration and uses the modem/SIM, separate
from the existing ILMS application SMS provider. This PR does not enable
outbound delivery or an unreviewed firmware protocol.

## Operational follow-up

Track queue age, expired and rejected operations, device-fix freshness and
broker worker state separately. Keep public health responses free of
coordinates, credentials and infrastructure internals. No silent purge is
introduced: specify and approve GPS/SMS retention, access and recovery policy
before automating deletion. Review physical firmware handling of delayed or
out-of-order ACKs, duplicate publication and cutover before removing its
previous configuration.
