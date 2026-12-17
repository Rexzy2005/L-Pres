# L-PRES

**L-PRES** is an integrated livestock management and agricultural intelligence platform built to help farmers manage their animals, spot potential health problems earlier, reduce livestock losses, track medications responsibly, and connect with veterinary, extension, insurance, and weather support.

The platform supports **Cattle, Poultry, Goats, Sheep, and other livestock**, serving smallholder farmers, commercial livestock farms, livestock owners, veterinarians, agricultural extension officers, agricultural organisations, and livestock insurance providers.

---

## Core Platform Capabilities

L-PRES brings seven connected capabilities into one platform:

| # | Capability | Status | Summary |
|---|---|---|---|
| 1 | **Smart Farm Record Management** | Available | Centralized digital farm profile, animal/herd registration, feeding, vaccination, breeding, disease/treatment, production, and expense records. |
| 2 | **AI-Powered Livestock Health Assistant** | In development | Voice-based symptom reporting, simple selectable options, photo-assisted context, guided follow-up questions, risk alerts, and veterinary referral (does not diagnose or prescribe). |
| 3 | **Responsible Antibiotic & Drug Management** | Designed to support | Medication logs, dosage and treatment history, vet prescription references, withdrawal-period monitoring, reminders, and incomplete-record alerts. |
| 4 | **Agricultural Information & Extension Network** | In development | Shared communication space for farmers and extension officers, with verified officer advisories clearly separated from community posts. |
| 5 | **Livestock Security & Hardware-Based Cattle Tracking** | In development (Hardware prototype) | Gate/boundary monitoring device that detects when animals pass defined points and sends movement alerts (not continuous real-time GPS map tracking). |
| 6 | **Livestock Insurance & Support Resource Centre** | Planned integration | Directory of livestock insurance providers, registration requirements, helplines, and guides (informational resource, not an insurer). |
| 7 | **Weather Intelligence & Agricultural Alerts** | Planned integration | Location-based weather forecasts, rainfall/temperature alerts, and practical farm preparation tips via external weather API integration. |

---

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

> **Current data flow:** The Vercel frontend still uses browser-local review data. The parallel FastAPI ILMS API uses PostgreSQL and Alembic and is not yet wired into the frontend. Existing poultry routes and records are retained. Do not enter operational farmer data in the review frontend.

**Backend handoff:** [progress](progress.md), [API and frontend service matrix](docs/10-API-DOCUMENTATION.md), [PostgreSQL schema](docs/09-DATABASE-SCHEMA.md), and [Render/Neon rollout](docs/17-DEPLOYMENT-AND-HANDOVER.md). For ILMS review, run verification through GitHub Actions only; the local instructions below describe legacy development and are not required for CI or deployment. Do not run migrations against Neon or deploy Render without separate approval.

---

## Requirements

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

## Docker Compose Deployment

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
- **Insurance & Weather:** L-PRES is not an insurance provider and does not guarantee loan or insurance approvals. Live weather integration requires an external weather API.
- **Demo Data:** Browser-local demo records and fictional institution sample profiles are for demonstration only and must not be treated as live farmer underwriting data.
- **Secrets:** Never commit `.env`, `.env.local`, `.env.production`, database credentials, or private keys.
