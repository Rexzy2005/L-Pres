# ILMS notification delivery

Disabled by default. No vendor, scheduler, webhook or service is provisioned. In-app notifications do not need SMS. Do not enable without institutional approval of the gateway, generic template, privacy arrangements, cost, pending queue and worker schedule.

## Operator contract

Use dedicated server process variables for the API and worker: `ILMS_NOTIFICATION_SMS_ENABLED=1`, `ILMS_NOTIFICATION_SMS_URL` (approved HTTPS endpoint, optional port, plain path without credentials, query or fragment), `ILMS_NOTIFICATION_SMS_TOKEN` (dedicated bearer secret). Never reuse recovery credentials. Restrict egress to the approved endpoint and disable request, response and SQL parameter logging. No automatic fallback. Keep tokens out of browser settings, source, command arguments and logs.

After approval only, the one-shot command from `backend` is `python -m app.scripts.deliver_ilms_notifications --send --limit 25`. Limit 1–100, default 25. Exit 2 for missing opt-in or invalid configuration, 1 for batch interruption, 0 for normal processing (including no work, suppression and recorded provider failures). The count is jobs processed, not messages delivered. Schedule separately with an execution deadline. To pause, stop invocations and remove the enable flag from both processes. Existing preferences and queued jobs persist, so review backlog before resuming.

`GET /api/v1/ilms/notifications/preferences` keeps `items` (kind, channel, enabled) and `defaults` (only in_app true). `available` has the same four boolean keys: in_app true, email and push false, sms true only with configuration and a usable independently verified active account phone. This is eligibility, not a gateway health check or proof of scheduling. PUT records preferences as before. Delivery rechecks account, applicable resource scope, category and channel preferences, then resolves users.phone using ilms_profiles.phone_verified_at. Any phone-change workflow must invalidate verification. Missing verification suppresses the job without sending.

## Gateway contract

HTTPS POST with JSON `to` (Nigerian E.164) and `template` (`workspace_update` only). The gateway must map this to a generic sign-in prompt without domain details or links. Headers include `Authorization: Bearer <secret>` and `Idempotency-Key: <outbox UUID>`. Require durable deduplication across retries and lease recovery, returning the same acceptance for repeated keys. No redirects. Five-second socket timeout.

Only HTTP 200, 201 or 202 with a JSON object up to 4096 bytes containing `accepted: true` and `reference` (unique opaque nonzero canonical lowercase UUID string) counts as **accepted**. Never infer **delivered**. A separately authenticated receipt integration is required for delivery evidence and is not included here. Monitor aggregate outbox statuses. Submission failures retry after 2, 4, 8 and 16 minutes, then fail on attempt five. Interrupted claims expire after five minutes. Investigate terminal failures with the provider before any authorized replay, as a timeout can hide an acceptance.

Verification target: GitHub Actions isolated PostgreSQL suite, `tests_ilms/test_delivery.py` with substituted HTTPS transport. No live provider validation.
