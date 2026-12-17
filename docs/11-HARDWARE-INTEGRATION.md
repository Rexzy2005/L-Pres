# ILMS hardware and live updates

The backend provides an authenticated, vendor-neutral HTTPS intake and scoped location updates. [Normalized gateway contract](19-GPS-INGESTION-CONTRACT.md) defines the device provisioning sequence, bearer token boundary, event schema, duplicate handling, timestamp validation, freshness, safe-zone behavior and cursor contract.

No tracker model, carrier, GPS update cadence, firmware protocol, device battery life or field accuracy has been verified. For physical acceptance, the hardware team must provide the actual transport, a sample fix and supported capability list. In staging, provision a test device; submit a permitted synthetic event, then a real fix with the hardware team; verify rotation, latest fix, delayed history, offline behavior, safe-zone behavior where supported, and cross-farm rejection. Ensure credentials stay device-side.

The live-update baseline is authenticated paginated polling for stored events. It uses PostgreSQL as the durable source; a user who loses a precise grant cannot use an old cursor to bypass it. There is no direct browser database access or public coordinate stream. Enable a Neon Realtime subscription only after a separate authorization, reconnect, revocation, capacity and privacy review.
