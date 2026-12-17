# ILMS verification

Use GitHub Actions only. The existing frontend jobs remain intact and verify the current frontend without connecting it to production. The new backend workflow starts PostgreSQL 16 on an isolated runner and requires no repository or Neon credentials.

| Job | What it proves |
| --- | --- |
| PostgreSQL / fresh | Alembic initializes an empty PostgreSQL database. Readiness, schema catalog and OpenAPI generation work on that database. Configuration and legacy API regressions run separately from the PostgreSQL domain tests. |
| PostgreSQL / legacy-upgrade | Starting from the existing head, a legacy record survives migration and the updated API works with the migrated schema. |
| Neon backend configuration | Synthetic configuration tests. The optional live check is separately dispatched on main against an approved non-production URI. |
| ILMS frontend CI | The original UI, browser actions, mock adapters and production build still work without the backend cutover. |

Both backend jobs run the ILMS endpoint suites on actual PostgreSQL. Browser-to-deployed-Render verification, real tracker hardware, authorized Neon storage, provider delivery and real account onboarding remain separate rollout gates; isolated CI is not evidence that any of them worked live.

The production migration workflow is not a test and is never triggered by a PR. It is for later authorized rollout, with a protected GitHub environment and a separately stored direct Neon credential.
