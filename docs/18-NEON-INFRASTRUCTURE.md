# L-PRES infrastructure: Neon and Render

The initial connectivity change is PR #10. The subsequent backend branch prepares HTTP and storage adapters without deploying Render, running production migrations, or replacing the Vercel frontend’s mock services.

## Approved topology

| Layer | Provider and boundary |
| --- | --- |
| Frontend | Vercel. Use the existing authorized FastAPI HTTPS API URL when connecting the frontend in a later phase. Never give Vercel client code a database URI or a provider credential. |
| Backend | Render, with the existing FastAPI, SQLAlchemy, psycopg and Alembic code. The backend branch preserves the Render service and changes startup to avoid automatic migrations. See [backend handoff](19-BACKEND-DELIVERY.md). |
| Database | Existing Neon project [lpres-ilms](https://console.neon.tech/app/projects/muddy-frog-62095114/), project ID `muddy-frog-62095114`, organization `org-hidden-snow-87272842`. |
| File storage | Neon Object Storage, behind a private server-side S3-compatible adapter. No bucket or storage credential is required in this pass. |
| Realtime | Evaluate Neon Realtime behind a future subscription adapter. Do not enable it for sensitive data before authorization, behavior and capacity are verified. |
| CI | GitHub Actions. Static configuration tests use synthetic inputs; the optional live check uses an isolated Neon database and runs read-only. |

## Server-only configuration

| Variable | Where and what to configure |
| --- | --- |
| `DATABASE_URL` | Render backend environment. Use the pooled Neon URI copied from the **authorized** branch and database. A direct Neon URI is also accepted when intentional. Preserve the provided TLS options. |
| `DATABASE_MIGRATION_URL` | Render backend environment or the separately authorized migration job. When runtime uses a pooled Neon URI, use its matching **direct** endpoint and database here. Alembic rejects a pooler or mismatched Neon endpoint. Use a separate migration role when available. |
| `SECRET_KEY` | Existing secret used by FastAPI authentication. Do not replace or rotate it just to change database providers. |
| `BACKEND_CORS_ORIGINS` | At authorized backend rollout, set the exact Vercel HTTPS origin(s) for this frontend, including `https://lpres-ilms.vercel.app` if that remains the production domain. No wildcard. |
| `NEON_CI_DATABASE_URL` | GitHub Actions environment `neon-ci`, not Render or Vercel. Use a dedicated non-production database/branch with a restricted login. Never use production credentials for this check. |

Keep URLs in secret stores. The examples contain placeholders only. [Neon pooling guidance](https://neon.com/docs/connect/connection-pooling) explains when to use direct connections. [Render's environment settings](https://render.com/docs/configure-environment-variables) offer **Save only**, which does not deploy. Do not choose **Save, rebuild, and deploy** for this task. An older Render deployment may still run Alembic on startup. The backend branch removes that startup migration and adds a separately authorized, protected workflow. This PR does not apply any migrations.

## Link the Codex workspace

Use the official [Neon setup instructions](https://neon.com/get-started/prompt.md) in the source checkout, on an authorized computer. Authenticate via the Neon browser flow or use an organization/project-scoped credential supplied through a secret manager. Do not paste a credential into chat, a GitHub comment, or a command argument. Use Codex's agent ID and omit the Node configuration layer for this Python backend:

```sh
neon init -y --agent codex --org-id org-hidden-snow-87272842 --project-id muddy-frog-62095114 --no-config
```

Keep generated connection settings and linkage files private; they are not part of the PR. Verify the linked branch before using its connection details. The command above is not a backend deployment, not permission to run a migration, and not permission to enable additional Neon services.

## Integration boundaries

- **Neon Object Storage:** The [storage API](https://neon.com/docs/storage/overview) supports S3-compatible clients and branch-aware storage. FastAPI authorizes uploads and downloads for the specific resource. Keep buckets private and store object keys and ownership in Postgres. Serve private files through the authorized API; validate uploaded media before use. Never hand browsers S3 account credentials. Confirm that permissions, presigning, retention, and branch inheritance fit approved data policies before provisioning; don't fork private production attachments into a public preview.
- **Neon Realtime:** Neon can deliver [results of live SQL queries](https://neon.com/docs/realtime/how-it-works). Keep FastAPI authorization and the existing token architecture in front of any subscription grant. Prototype constrained subscriptions for authorized last-known livestock locations, chats or advisories only after normal backend writes work. Verify access revocation, reconnect behavior, tenant isolation, stale locations, and load/cost. Don't expose SQL credentials or unconstrained queries to the browser. The approved fallback is a FastAPI-protected API or streaming design if Neon Realtime isn't a fit. There is no Better Auth, replication or client SQL configuration. The implementation uses scoped HTTP polling until a Neon Realtime subscription is separately proven suitable.

## GitHub-only verification

The PR workflow runs focused tests with synthetic URLs and does not open a database connection. For a live smoke check, scope the `neon-ci` GitHub environment to `main`, store the isolated URI as `NEON_CI_DATABASE_URL`, then dispatch **Neon backend configuration** on `main` with **verify_live_connection** enabled. This uses `SELECT 1` in a read-only transaction, without migrations, seed data, or reading application tables. Missing credentials fail the requested smoke check rather than reporting success. Never place a production URI in the CI environment.
