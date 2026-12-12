# LogCleaner — Log Monitoring & Observability Platform

**LogCleaner** is a full-stack log ingestion, deduplication, and observability platform built with **Angular**, **Go (Golang)**, and **PostgreSQL**. It helps engineering teams ingest structured and raw application logs, detect noisy duplicate log patterns, analyze error spikes in `Asia/Kolkata` (IST) time buckets, and investigate incidents from a dark, developer-first dashboard.

---

## Problem Statement

Modern microservice architectures generate thousands of log events per minute across disparate services (`auth-service`, `payment-service`, `checkout-service`, `api-gateway`). When incidents happen:
1. Engineers struggle to correlate logs across services, severity levels, and IST date boundaries.
2. Repeated errors (such as retry storms or expired token floods) inflate storage costs and obscure root causes.
3. Lightweight teams need fast, self-hostable observability without heavyweight enterprise infrastructure.

## Solution

LogCleaner provides:
- **Multi-mode log ingestion**: Structured JSON API, raw single-line log parser, and transactional bulk ingestion.
- **Real-time observability**: Live Server-Sent Events (SSE) stream pushing newly ingested logs to the dashboard.
- **Duplicate detection**: Groups repeated messages across services, tracks occurrences, and calculates deduplication savings.
- **IST-native analytics**: Time-series volume buckets, service-wise breakdowns, error trend comparison, and configurable error-rate alert thresholds anchored to `Asia/Kolkata`.

---

## Architecture

```text
+-----------------------+        HTTP / SSE         +--------------------------+        pgxpool        +--------------------+
|   Angular Dashboard   | <-----------------------> |     Go REST & SSE API    | <-------------------> |     PostgreSQL     |
|  (Port 4200 / Nginx)  |    /api/v1/* & /health    |        (Port 8081)       |   Parameterized SQL   |    (Port 5432)     |
+-----------------------+                           +--------------------------+                       +--------------------+
                                                              |
                                         +--------------------+--------------------+
                                         |                    |                    |
                                    Middleware            Services            Repository
                               (CORS, Rate Limit,    (Parser, Validation,    (Transactions,
                                Logger, Recover)       SSE Broker)          Analytics Queries)
```

---

## Technology Stack

| Layer | Technology |
| --- | --- |
| Frontend | Angular 22 (Standalone Components, Signals, Router, HttpClient), SCSS |
| Backend | Go 1.27 (`net/http`, `pgx/v5`, `time/tzdata`) |
| Database | PostgreSQL 16 |
| Real-Time | Server-Sent Events (SSE) |
| DevOps | Docker, Docker Compose, Nginx reverse proxy |
| Testing | Go `testing` (`httptest`), Angular + Vitest |

---

## Features

- **Overview Dashboard**: KPI summary cards (Total, Error, Warning, Info, Debug), error-rate alert banner, log-level distribution bar, time-series SVG chart, and recent activity table.
- **Log Explorer**: Combined filtering by keyword (`message`, `source`, `service`, `id`), severity level, service name, and `Asia/Kolkata` date range (`start` / `end`), pagination, CSV export, and loading/empty/error states.
- **Log Details View**: Complete metadata inspection (`id`, `timestamp` in IST & ISO, `level`, `source`, `service`, `message`) with one-click JSON copy.
- **Log Ingestion**: Manual structured form, raw text parser (`YYYY-MM-DD HH:MM:SS LEVEL SOURCE MESSAGE`), and transactional bulk ingestion with a one-click sample log loader.
- **Duplicate Detection**: Total duplicate count, deduplication rate, and grouped repeated messages with affected services and quick drill-down.
- **Analytics & Trends**: Date-range analytics, service-wise severity breakdown, time-series volume with error overlay, error trend direction, and configurable alert threshold.
- **Security & Reliability**: Parameterized SQL queries, strict JSON decoding (`DisallowUnknownFields`), request body size limits, per-IP rate limiting, CORS restrictions, panic recovery, structured JSON errors, and graceful shutdown.

---

## Project Folder Structure

```text
LogCleaner/
├── backend/
│   ├── cmd/api/main.go                  # Entrypoint, routing, middleware, graceful shutdown
│   ├── internal/
│   │   ├── config/database.go           # Env loader, pgxpool setup, IST timezone, schema init
│   │   ├── handler/
│   │   │   ├── log_handler.go           # HTTP & SSE handlers, CSV export, validation
│   │   │   └── log_handler_test.go      # Handler unit tests
│   │   ├── middleware/
│   │   │   ├── middleware.go            # Recover, RequestLogger, CORS, RateLimit
│   │   │   └── middleware_test.go       # Middleware unit tests
│   │   ├── models/log.go                # Domain & API response structs
│   │   ├── repository/log_repository.go # Parameterized PostgreSQL queries & analytics
│   │   └── service/
│   │       ├── log_parser.go            # Raw text log parser
│   │       ├── log_parser_test.go       # Parser unit tests
│   │       ├── log_service.go           # Validation & business logic
│   │       ├── log_service_test.go      # Service unit tests
│   │       └── stream.go                # SSE event broker
│   ├── migrations/001_init.sql          # PostgreSQL schema & indexes
│   ├── Dockerfile
│   ├── go.mod
│   └── go.sum
├── frontend/
│   ├── src/app/
│   │   ├── models/log.model.ts
│   │   ├── services/log-api.service.ts
│   │   ├── pages/
│   │   │   ├── overview/overview.component.ts
│   │   │   ├── log-explorer/log-explorer.component.ts
│   │   │   ├── log-detail/log-detail.component.ts
│   │   │   ├── ingestion/ingestion.component.ts
│   │   │   ├── duplicates/duplicates.component.ts
│   │   │   └── analytics/analytics.component.ts
│   │   ├── utils/format.ts
│   │   ├── app.ts / app.html / app.scss / app.routes.ts / app.config.ts
│   ├── nginx.conf
│   ├── proxy.conf.json
│   └── Dockerfile
├── samples/sample-logs.txt              # Sample bulk log file for demo/testing
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md
```

---

## Database Schema

Defined in `backend/migrations/001_init.sql` (and verified automatically on backend startup):

```sql
CREATE TABLE IF NOT EXISTS logs (
    id TEXT PRIMARY KEY,
    timestamp TIMESTAMPTZ NOT NULL,
    level VARCHAR(16) NOT NULL,
    source VARCHAR(128) NOT NULL,
    message TEXT NOT NULL,
    service VARCHAR(128) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_logs_timestamp ON logs (timestamp DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_logs_level ON logs (level);
CREATE INDEX IF NOT EXISTS idx_logs_service ON logs (service);
```

---

## API Documentation

Base URL: `http://localhost:8081`

| Method | Endpoint | Description |
| --- | --- | --- |
| `GET` | `/health` | Service and PostgreSQL connectivity health check |
| `POST` | `/api/v1/logs` | Create a single structured JSON log |
| `GET` | `/api/v1/logs` | Paginated log query (`search`, `level`, `service`, `start`, `end`, `page`, `limit`) |
| `GET` | `/api/v1/logs/{id}` | Retrieve complete details for a single log by ID |
| `POST` | `/api/v1/logs/ingest` | Parse and store a single raw log line (`text/plain`) |
| `POST` | `/api/v1/logs/bulk-ingest` | Parse and store newline-delimited logs in a DB transaction |
| `GET` | `/api/v1/logs/stats` | Counts grouped by log level (`INFO`, `WARNING`, `ERROR`, `DEBUG`) |
| `GET` | `/api/v1/logs/duplicates` | Duplicate count, deduplication rate, and grouped duplicate messages |
| `GET` | `/api/v1/logs/analytics` | Time series (IST), service distribution, and error trend (`start`, `end`, `threshold`) |
| `GET` | `/api/v1/logs/services` | List of distinct services |
| `GET` | `/api/v1/logs/export` | Export filtered logs as CSV |
| `GET` | `/api/v1/logs/stream` | Real-time Server-Sent Events stream of newly ingested logs |

---

## Installation & Local Development

### Prerequisites
- Go 1.24+ (module targets Go 1.27.5)
- Node.js 20+ & npm
- PostgreSQL 15+

### 1. Configure Environment
Copy `.env.example` to `.env` in the repository root and set your PostgreSQL credentials:
```bash
cp .env.example .env
```
Create the PostgreSQL database `logcleaner` if it does not already exist:
```sql
CREATE DATABASE logcleaner;
```

### 2. Run the Backend
```bash
cd backend
go test ./...
go run ./cmd/api
```
Backend listens at `http://localhost:8081`.

### 3. Run the Frontend
```bash
cd frontend
npm install
npm start
```
Angular dev server listens at `http://localhost:4200` and proxies `/api` and `/health` to `http://localhost:8081`.

---

## Docker & Deployment

### Option 1: Docker Compose (VPS / VM / Local Containers)
1. Create `.env` from `.env.example` and set `DB_PASSWORD`:
   ```bash
   cp .env.example .env
   ```
2. Build and start PostgreSQL, Go backend, and Angular Nginx frontend:
   ```bash
   docker compose up --build -d
   ```
3. Access the application:
   - **Dashboard**: `http://localhost:4200`
   - **Backend API**: `http://localhost:8081/health`
4. Stop services:
   ```bash
   docker compose down
   ```

### Option 2: Vercel (Frontend) + Render (Backend & PostgreSQL)
1. **Deploy Backend + PostgreSQL on Render** (using [render.yaml](render.yaml)):
   - Push this repository to GitHub.
   - In Render Dashboard, click **New → Blueprint**, select your repository, and apply `render.yaml` (creates `logcleaner-db` PostgreSQL and `logcleaner-api` Docker web service).
   - Copy your Render backend URL (e.g., `https://logcleaner-api.onrender.com`).
2. **Deploy Frontend on Vercel** (using [frontend/vercel.json](frontend/vercel.json)):
   - Replace `YOUR-RENDER-BACKEND.onrender.com` in `frontend/vercel.json` with your actual Render backend hostname and commit/push.
   - In Vercel Dashboard, import your GitHub repository and set **Root Directory** to `frontend`.
   - Vercel automatically uses `npm run build` and output directory `dist/frontend/browser`, proxying `/api/*` and `/health` to Render.
3. **Update CORS on Render**:
   - In Render → `logcleaner-api` → **Environment**, set `CORS_ALLOWED_ORIGINS` to your deployed Vercel URL (e.g., `https://logcleaner.vercel.app`).

---

## Hackathon Demo Script

Follow this 8-step walkthrough when presenting to judges:

1. **Open the Dashboard**: Navigate to `http://localhost:4200`. Point out the live API/PostgreSQL health indicator in the sidebar and IST (`Asia/Kolkata`) timezone alignment.
2. **Show Log Statistics**: On **Overview**, highlight the Total, Error, Warning, Info, and Debug KPI cards, level distribution bar, and volume over time chart.
3. **Ingest a New Log**: Open **Ingestion**. Click **Load Sample Hackathon Logs** under *Bulk Log Ingestion* and submit to ingest realistic microservice logs inside a single PostgreSQL transaction (or use *Manual Structured Log* to trigger a real-time SSE update).
4. **Search for an ERROR Log**: Open **Log Explorer**, filter Level = `ERROR`, and search for `timeout` or `JWT`. Click any row to open **Log Details** and show the structured JSON payload.
5. **Filter Logs by Date**: Select `Start Date` and `End Date` in `Asia/Kolkata` timezone and click **Apply** (plus demonstrate **Export CSV**).
6. **Show Duplicate Detection**: Open **Duplicates** from the sidebar to show the duplicate count, deduplication percentage, and grouped repeated error messages (`Invalid JWT signature...`, `Payment gateway timeout...`) with affected services.
7. **Demonstrate Analytics**: Open **Analytics** to show IST time-series volume with the error overlay, service-wise breakdown table, error trend direction, and configurable error-rate alert threshold.
8. **Explain the Architecture**: Summarize the clean Go layered architecture (`handler` → `service` → `repository` → `pgxpool` transactions), Angular signals + SSE real-time updates, and Docker Compose deployment.

---

## Screenshots

![LogCleaner Overview Dashboard](docs/screenshots/overview.png)

- `Overview Dashboard` — KPI cards, error-rate alert banner, log volume chart, level distribution, and live activity feed
- `Log Explorer & Details` — Multi-filter search, IST timestamps, CSV export, and JSON inspection
- `Duplicate Detection & Analytics` — Grouped duplicate insights and error trend monitoring

---

## Future Improvements

- Automated alert webhook integrations (Slack, PagerDuty, Discord) when error thresholds trigger
- Saved filter presets and user authentication / RBAC
- Log retention policies and partitioned PostgreSQL tables for high-volume workloads
- OpenTelemetry trace ID correlation across services
