# Set up the independent ILMS EMQX broker

Use the project's own EMQX Cloud **Serverless** deployment. Do not use Cattle Trace credentials, APIs, database, broker, or account. This guide is a configuration handoff, not evidence that the deployment or physical firmware is active. For message formats and behavior see [ILMS MQTT v1](18-MQTT-PROTOCOL.md); for device ownership and application credentials see [native tracker claims](ILMS-NATIVE-HARDWARE-CLAIMS.md).

## 1. Create the deployment and deny unlisted traffic

1. In the [EMQX Cloud Console](https://cloud-intl.emqx.com/), create or select the project owned by ILMS. Choose **New Deployment → Serverless** and enter the deployment name `ilms`. Keep **Spend Limit** at `0` for free-quota-only use. Review the terms and deploy. A free usage cap is not a guarantee of availability; the service can stop accepting traffic when quota is exhausted. See [Serverless creation](https://docs.emqx.com/en/cloud/latest/create/serverless.html).
2. When the deployment is **Running**, open **Overview**. Copy **Address** as a hostname without a scheme, path, or port; download the **CA Certificate** for clients that need it. Use MQTT 5 over TLS, port **8883**, with that same hostname as SNI and verified server name. Do not use the resolved IP, plaintext port 1883, a public sample broker, or insecure certificate mode. Port 8084 is the service's TLS WebSocket listener, not the ILMS worker transport. See [Serverless connection](https://docs.emqx.com/en/cloud/latest/deployments/port_guide_serverless.html).
3. Before connecting clients, go to **Access Control → Client Authorization → All Users → Add**. Set **Topic** `#`, **Action** `Publish & Subscribe`, **Permission** `Deny`. Keep this final fallback in place and remove any broad global allow entries. Subject-specific rules apply before All Users. A one-click Whitelist Mode is not available on Serverless; this explicit deny is the documented alternative. See [default authorization](https://docs.emqx.com/en/cloud/latest/deployments/default_authz.html). Also verify that system/shared subscriptions are not usable by the configured accounts; do not grant them.
4. In **Access Control → Client Authentication → Add**, create the username/password entries listed below. Use the built-in database, with no superuser privileges. Anonymous logins are disabled on Serverless. Do not configure external HTTP authentication/authorization: the selected tier does not support [HTTP authentication](https://docs.emqx.com/en/cloud/latest/deployments/http_auth.html) or [HTTP authorization](https://docs.emqx.com/en/cloud/latest/deployments/http_authz.html).

## 2. Create dedicated identities and grants

| Client | MQTT username | MQTT client ID | Password |
| --- | --- | --- | --- |
| One ILMS worker | `ilms-worker` | `ilms-backend` | Unique random secret, entered in Render as `MQTT_PASSWORD` |
| Each collar | Its canonical, lowercase ILMS tracker UUID | `ilms-device-<same UUID>` | Different unique random secret for each collar |

Set the worker's `MQTT_USERNAME` to the account you created (the table uses `ilms-worker`). Do not reuse the worker identity for tests or for a collar. Client ID is a naming/session convention, not an authentication factor; do not use Client ID grants. A hardware serial, public tracker UUID, claim secret, and MQTT password are different things.

The firmware needs a *second* per-device secret: the ILMS device-ingest token supplied through authorized tracker provisioning or rotation. Only the broker password goes in the MQTT CONNECT password field. The separate ingest token goes in the v1 application envelope; the backend validates it and the registry independently. Never expose either to Vercel, public URLs, topic names, logs, source control, or chat. Restrict the broker console and backups to the operators who can manage/see credentials. Broker transport is encrypted; the broker still processes MQTT payloads, so do not enable payload logging or unrelated data export.

Under **Client Authorization → Username**, add one **Allow** row per action/topic below. Use the literal assigned UUID in collar rows; braces are explanatory, not part of the topic. Use the literal `+` in worker rows. No additional wildcard grants, no client ID grants, no global allows.

| Topic suffix | Worker rule on `ilms/v1/devices/+/<suffix>` | Each collar rule on `ilms/v1/devices/{uuid}/<suffix>` |
| --- | --- | --- |
| `telemetry` | Subscribe | Publish |
| `heartbeat` | Subscribe | Publish |
| `events` | Subscribe | Publish |
| `presence` | Subscribe | Publish |
| `config` | Publish | Subscribe |
| `config/ack` | Subscribe | Publish |
| `commands` | Publish | Subscribe |
| `commands/ack` | Subscribe | Publish |
| `sms` | Subscribe | Publish |

All nine topics use QoS 1 with Retain disabled. The worker uses MQTT 5. The collar may use MQTT 3.1.1 or 5 only after confirming certificate verification, SNI, and the full ILMS v1 message contract on the actual firmware. Presence is an explicit v1 message, not an LWT; abrupt disconnect shows as stale via heartbeat age, not as a fabricated offline event. The worker validates event and command bounds independently of EMQX broker limits.

## 3. Keep activation on the server

Keep `HARDWARE_INTEGRATION_ENABLED=false` until the v1 worker revision and migrations are approved, both broker credential types are scoped, and the staging collar is ready. The normal API and browser do not need the worker's broker secrets. In the dedicated Render backend worker's **Environment**, set the following; replace the hostname and password values privately:

```dotenv
HARDWARE_INTEGRATION_ENABLED=true
HARDWARE_TRANSPORT=mqtt
MQTT_HOST=<exact EMQX Overview Address>
MQTT_PORT=8883
MQTT_TLS_ENABLED=true
MQTT_USERNAME=ilms-worker
MQTT_PASSWORD=<unique worker password>
MQTT_CLIENT_ID=ilms-backend
MQTT_TOPIC_PREFIX=ilms/v1
MQTT_CODEC_MODULE=app.ilms.hardware_protocol_v1
MQTT_VERIFIED_CONTRACT_ID=ilms-v1
HARDWARE_SMS_ENABLED=false
```

Leave the individual `MQTT_*_TOPIC` variables unset to use the exact v1 topics above. A deliberately blank family disables that capability; do not set blank values by copying obsolete templates or override topic patterns.

In the separate **L-PRES API web service**, use its existing Neon and server
configuration. After the worker's authorized TLS and subscription checks pass,
set only `HARDWARE_INTEGRATION_ENABLED=true` and
`HARDWARE_TRANSPORT=mqtt` there to enable farmer command controls. The API uses
the ILMS v1 defaults; if an outbound topic family was intentionally disabled,
mirror that explicit blank value on the API. This declares the available
transport, not a live connection. Keep `HARDWARE_SMS_ENABLED=false` on both
services until the consented modem/SIM test; then enable it on both if approved.
Do not set `MQTT_USERNAME`, `MQTT_PASSWORD`, or client TLS private keys on the
API or Vercel.


The worker also needs the same approved server-side ILMS data/configuration dependencies as the API, including its Neon connection. Apply schema changes through the protected migration process, not worker startup. If system roots do not validate the assigned broker, upload the downloaded CA as a Render secret file and set `MQTT_TLS_CA_PATH` to its mounted path; do not disable TLS verification. Leave client certificate/key settings empty for this username/password setup.

Use backend root directory `backend`, the repository's backend dependency install/build instructions and start command `python -m app.ilms.hardware_worker`. Run exactly one consumer for this scope and keep its client ID stable across replacement. Do not add workers inside API replicas, and do not set broker secrets in Vercel.

- **Presentation:** use a bounded, supervised session with the approved worker running continuously from before rehearsal through the demo. The Free Render HTTP API may need a normal request before the session. Do not use artificial traffic to keep it awake. If no approved worker host or physical collar is available, show only what is verifiable and label it accordingly.
- **Continuous monitoring:** use an approved continuously running worker (e.g., a Render Background Worker once authorized), with a restart policy, bounded retry and monitoring, plus an appropriately available API. A Free Render web service spins down after 15 minutes without inbound requests/messages; its outgoing MQTT connection does not keep it up. No paid infrastructure is implied or authorized here. See [Render Free](https://render.com/docs/free) and [background workers](https://render.com/docs/background-workers).
- **Webhook: leave disabled.** EMQX Cloud Serverless supports forwarding via [HTTP Server/Webhook data integration](https://docs.emqx.com/en/cloud/latest/data_integration/http_server.html). ILMS v1 uses direct TLS MQTT in both directions; those forwarding actions are not an interchangeable substitute and cannot dispatch worker jobs. No verified broker-authenticated webhook translating the v1 envelope and preserving authorization, deduplication and non-logging exists here. Do not route broker payloads to existing device HTTP ingress or enable dual intake.

## 4. Verify and operate

- GitHub Actions is the automated verification environment. Its isolated broker and virtual clients prove integration behavior, not production reachability or firmware compatibility. Do not run the app/test harness on the project owner's machine.
- After authorized staging activation, verify the worker reports a TLS connection **and** accepted subscriptions; in EMQX **Clients**, confirm the expected authenticated username and client ID. Use two authorized staging accounts to prove each can publish/subscribe on its own allowed topics, cannot publish another tracker's telemetry or subscribe to its commands/config, and cannot publish its own commands/config or subscribe to a wildcard. Verify wrong/missing passwords do not connect. Check authorization results and observed delivery, not just client socket status. Do not use wildcards or production data for a demonstration.
- Verify one collar's accepted timestamped fix, replay without duplication, stale status following lost connectivity, and a scoped device ACK for one approved configuration action. Broker PUBACK is not device application. A browser connection or redacted credential alone is not acceptance.
- **Worker password rotation:** stop the old worker, change the password in EMQX & Render, disconnect any old connection if present, and start exactly one worker using the same stable client ID. Check reconnect and subscribe before announcing recovery. For normal rotation, stop the client gracefully rather than deleting the session to preserve any usable queued delivery.
- **Collar rotation/revocation:** handle MQTT password and ILMS ingest token independently. For a lost/compromised unit, suspend or revoke in ILMS, remove the EMQX username's authentication and authorization entries, then kick its remaining clients (match by both username and known client ID; the username is what authenticates). Verify both broker reconnect and backend application ingest are rejected. For planned rotation, replace the broker password and separately rotate the ILMS ingest token when indicated; securely provision the replacement(s) before reconnect. In a compromise, kick old sessions intentionally even if pending broker data is lost. The [Serverless Client Management API](https://docs.emqx.com/en/cloud/latest/api/serverless.html) documents disconnection support. Do not give the worker a broker-management API key.

## Serverless limits to plan for

The [published Serverless quotas](https://docs.emqx.com/en/cloud/latest/create/restriction.html) include 1,000 concurrent connections, 2,000 authentication rows and 2,000 authorization rows, 100 authorization rows per username/client ID, 10 subscriptions per client, 10 publishes per second per client, and a 1 MB broker message limit. ILMS has tighter wire limits. This literal-row setup uses 9 authorization rows per collar, 9 for the worker and 1 fallback, so the default row cap leaves room for at most 221 collars before staging accounts or other rules. Plan a review before that point; do not widen permissions to fit. Also monitor free session-minute and traffic usage, reconnect rates and accepted-versus-rejected ingress. Broker queues and session lifetimes are finite; the MQTT 3.x session expiry in the plan table does not verify an MQTT 5 retention guarantee. Prove device-side buffering and replay in an authorized field check.
