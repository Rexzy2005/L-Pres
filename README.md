# L-PRES Integrated Livestock Management System (ILMS)

This repository contains the institutional livestock platform for the Livestock Productivity and Resilience Support Project in Plateau State, Nigeria. It connects farmers and market partners with extension workers and authorized L-PRES teams. A market organisation is not a separate software tenant. There is no subscription, payment or automated diagnosis service.

## Operational workflows

- Register livestock or crop farms, identify animals and groups, keep activity and feed records, and record income, expenses, settlements and custody transfers.
- Report observations for professional review, request extension assistance, record field visits, exchange messages and acknowledge approved advisories.
- Publish resources or livestock availability, manage requests and reservations, and resolve complaints under organisation and district controls.
- Monitor paired devices and report livestock security incidents. [Physical tracker acceptance](docs/19-GPS-INGESTION-CONTRACT.md) remains a separate requirement.
- Verify farmers, administer authorized assignments, and export scoped reports. The server enforces ownership, permissions and resource relationships.

**Start here:** [Release and rollback gates](docs/17-DEPLOYMENT-AND-HANDOVER.md) · [Implementation status](docs/15-IMPLEMENTATION-STATUS.md) · [Test coverage](docs/13-TESTING-AND-QUALITY-ASSURANCE.md) · [Operator checks](docs/21-OPERATIONS-STATUS.md) · [Notification delivery](docs/20-NOTIFICATION-DELIVERY.md).

## Tech Stack & Project Structure

- **Frontend**: Next.js 14, React, TypeScript, Tailwind CSS
- **Backend**: Python FastAPI, PostgreSQL, Alembic

```text
frontend/              Next.js 14 application (TypeScript, React, Tailwind CSS)
backend/               FastAPI application, PostgreSQL models, and Alembic migrations
deploy/                Deployment configuration and assets
docs/                  Architecture notes, runbooks, and development plans
scripts/               Deployment, SSL certificate, diagnostics, and test scripts
```

> **Data modes:** Build the connected frontend with `NEXT_PUBLIC_ILMS_LIVE=true`. Vercel production builds reject a missing or different value. The browser uses the same-origin Next.js gateway `/api/ilms-live` with HTTP-only cookies, not direct database access. FastAPI at `/api/v1/ilms` persists authorized operations in PostgreSQL. Browser-local review mode is synthetic only and is not synchronized. The separately gated farmer pilot can make real API writes. Never copy review identities into live data.

**Backend handoff:** [progress](progress.md), [API and frontend service matrix](docs/10-API-DOCUMENTATION.md), [PostgreSQL schema](docs/09-DATABASE-SCHEMA.md), and [Render/Neon rollout](docs/17-DEPLOYMENT-AND-HANDOVER.md). For ILMS review, run verification through GitHub Actions only; the local instructions below describe legacy development and are not required for CI or deployment. Do not run migrations against Neon or deploy Render without separate approval.

---

## Requirements for the legacy development reference

- **Node.js** 18.17+ and **npm**
- **Python** 3.12
- **PostgreSQL** 16 (local installation or Docker)
- **Git**

---

## Frontend Setup

Run from `C:\Users\HP\Desktop\L-Pres\frontend`:

```powershell
cd frontend
npm ci
Copy-Item .env.example .env.local
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Set `NEXT_PUBLIC_API_URL` in `frontend/.env.local` to your backend API base URL (default: `http://localhost:8000/api/v1`).

### Useful Frontend Commands

```powershell
npm run dev              # Start the development server
npm run build            # Create a production build
npm run start            # Serve the production build
npm run test:workflows   # Run simulated-data workflow tests
npx tsc --noEmit         # Type-check TypeScript
npm run lint             # Run Next.js lint (requires ESLint setup)
```

---

## Backend Setup

### 1. Start PostgreSQL

Start PostgreSQL 16 locally or via Docker:

```powershell
docker run --name jari-postgres `
  -e POSTGRES_DB=jari_db `
  -e POSTGRES_USER=jari_user `
  -e POSTGRES_PASSWORD=jari_dev_password `
  -p 5432:5432 `
  -d postgres:16-alpine
```

If the container already exists, start it with `docker start jari-postgres`.

### 2. Create Virtual Environment & Install Dependencies

Run from `C:\Users\HP\Desktop\L-Pres\backend`:

```powershell
cd backend
py -3.12 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
Copy-Item .env.example .env
```

Review `backend/.env` and ensure at least:

```dotenv
DATABASE_URL=postgresql+psycopg://jari_user:jari_dev_password@localhost:5432/jari_db
SECRET_KEY=replace_with_a_local_random_secret_of_at_least_32_characters
BACKEND_CORS_ORIGINS=["http://localhost:3000"]
```

### 3. Run Migrations & Start the API

```powershell
alembic upgrade head
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Useful local endpoints:
- Health check: [http://localhost:8000/health](http://localhost:8000/health)
- API root: [http://localhost:8000/](http://localhost:8000/)
- OpenAPI docs: [http://localhost:8000/docs](http://localhost:8000/docs)
- OpenAPI JSON: [http://localhost:8000/api/v1/openapi.json](http://localhost:8000/api/v1/openapi.json)

### Optional: Seed an Administrator & Run Backend Tests

```powershell
python -m app.scripts.seed_admin --phone 08030000000 --name "L-PRES Administrator" --password "use-a-private-password"
pytest
```

---

## Legacy Docker Compose deployment (not the ILMS release procedure)

`backend/docker-compose.prod.yml` runs PostgreSQL and the FastAPI service (binding to `127.0.0.1:8000`) and applies Alembic migrations on startup:

```powershell
cd backend
Copy-Item .env.production.example .env.production
# Edit .env.production with strong production credentials and BACKEND_CORS_ORIGINS
docker compose --env-file .env.production -f docker-compose.prod.yml up --build -d
docker compose --env-file .env.production -f docker-compose.prod.yml logs -f api
```

Stop without removing data volumes:

```powershell
docker compose --env-file .env.production -f docker-compose.prod.yml down
```

---

## Safety, Privacy & Demo Notes

- **Medical & AI Safety:** L-PRES does not provide definitive veterinary diagnoses or independently prescribe antibiotics/medications. Health risk alerts are precautionary and designed to support veterinary referral.
- **Operational data:** Review fixtures, CI and pilot activity are not evidence of an approved production deployment. Do not use real farmer data until the institution has accepted the operational environment.
- **Secrets:** Never commit `.env`, `.env.local`, `.env.production`, database credentials, or private keys.
