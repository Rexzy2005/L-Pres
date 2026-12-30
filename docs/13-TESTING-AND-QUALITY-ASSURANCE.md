# ILMS verification

Use GitHub Actions only. PR jobs run against disposable infrastructure. They do not require production credentials or authorize a migration, provider call or deployment. Inspect the checks for the exact release SHA.

| Job | What it proves |
| --- | --- |
| PostgreSQL / fresh | Alembic initializes an empty PostgreSQL database. Readiness, schema catalog and OpenAPI generation work on that database. Configuration and legacy API regressions run separately from the PostgreSQL domain tests. |
| PostgreSQL / legacy-upgrade | Starting from the existing head, a legacy record survives migration and the updated API works with the migrated schema. |
| Neon backend configuration | Synthetic configuration tests. The optional live check is separately dispatched on main against an approved non-production URI. |
| ILMS frontend CI | Browser-local review workflows, release config guard, domain tests and frontend build. |
| Public site review | Chromium at 320, 390, 768 and 1440 px. Static hero, keyboard navigation, role and market links, unavailable catalogue and computed styles on public and account pages. |
| ILMS farmer browser workflow | Isolated farmer pilot with mobile flows and the preview-only gate. |
| ILMS live workspace browser checks | Next.js, FastAPI and PostgreSQL. Compares role dashboards to SQL, captures responsive screenshots and checks cross-session handoffs with Chromium. |
| ILMS pitch data (PR only) | Exercises seed, login and disable against disposable PostgreSQL, not the separate manual actions. |

The public and live browser suites share `frontend/tests/ilms-site-styles.cjs`. It flags visible resting borders, thin hard shadows, outlines and em dashes in rendered fixture pages. Dashboard checks verify focus styling separately. The live suite publishes isolated feed, manure and livestock examples through the API, checks public privacy, grid and list layouts, price units and filtered return paths. The public and dashboard artifacts contain screenshots for visual inspection.

The live handoff test uses six isolated sessions. It searches past 200 animals, submits and reviews an illness, checks a denied credentialed action, exchanges a case message, verifies a farmer, closes support, records a visit and publishes an independently approved advisory. It compares three specialist reports and downloads the last of 2,001 farm rows without exposing individual IDs in the supervisor CSV. Inspect `dashboard-screenshots` for 320, 390, 768 and 1280 pixel financial layouts and the handoff forms.

Both backend jobs run the ILMS endpoint suites on actual PostgreSQL. Browser-to-deployed-Render verification, real tracker hardware, authorized Neon storage, provider delivery and real account onboarding remain separate rollout gates; isolated CI is not evidence that any of them worked live.

The production migration workflow is not a test and is never triggered by a PR. It is for later authorized rollout, with a protected GitHub environment and a separately stored direct Neon credential.
