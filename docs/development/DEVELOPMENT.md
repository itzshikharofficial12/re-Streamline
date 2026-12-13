# Development Guide

## Goal

Provide a predictable, reproducible development workflow for every Streamline contributor and AI agent.

## Repository Layout

```text
apps/
  web/                 Next.js web application (port 3000)
  api/                 Node.js / Express API server (port 4000)

services/
  media/               Ingestion, transcoding, recording (planned)
  realtime/            WebSockets, chat, presence (planned)
  analytics/           Analytics processing (planned)

packages/
  config/              Shared TypeScript and ESLint configurations
  types/               Shared TypeScript contracts and response types
  database/            Prisma and database layer (planned)
  auth/                Authentication and authorization (planned)
  validation/          Shared validation schemas (planned)
  ui/                  Shared UI component library (planned)
  utils/               Domain-agnostic utilities (planned)

infrastructure/        Docker and runtime infrastructure
scripts/               Database, development, media, and testing helpers
tests/                 Integration, e2e, load, and fixtures
docs/                  Project architecture and development documentation
```

---

## Local Development Setup

### 1. Prerequisites

Ensure your host environment has:

- **Node.js**: `v20.x` or `v24.x` (verified with `v24.9.0`)
- **pnpm**: `v9.x` (verified with `v9.0.0`)
- **Docker & Docker Compose**: Docker Desktop with Compose v2+ (verified with Docker `v29.9.1`, Compose `v5.6.0`)

### 2. Initial Setup

Clone the repository and copy the example environment file:

```bash
cp .env.example .env
```

Install monorepo dependencies:

```bash
pnpm install
```

---

## Local Infrastructure (Docker Compose)

The local infrastructure is managed via Docker Compose:

| Service    | Container               | Host port(s)                                       |
| ---------- | ----------------------- | -------------------------------------------------- |
| PostgreSQL | `streamline-postgres`   | 5434                                               |
| Redis      | `streamline-redis`      | 6379                                               |
| MinIO      | `streamline-minio`      | 9000 (S3 API), 9001 (console)                      |
| MediaMTX   | `streamline-mediamtx`   | 1935 (RTMP), 8888 (HLS), 8889 + 8189 (WebRTC/WHIP) |
| Transcoder | `streamline-transcoder` | none (builds `services/media/transcoder`)          |
| HLS origin | `streamline-hls-origin` | 8080                                               |

After changing transcoder code run `docker compose up -d --build transcoder`.

Recordings: the transcoder uploads each broadcast's ladder to MinIO (`recordings/<id>/`) and the HLS origin serves replays at `http://localhost:8080/vod/<id>/master.m3u8`. Disable with `RECORDING_ENABLED=false`. After editing `infrastructure/nginx/hls-origin.conf.template` (rendered by the nginx entrypoint with `HLS_SIGNING_SECRET`), run `docker compose up -d --force-recreate hls-origin`. Live playback URLs are signed (`/hls/<expires>/<sig>/<user>/master.m3u8`, ADR-0009), so copy them from the API rather than building them by hand.

### Start Infrastructure

Start the containers in detached mode:

```bash
docker compose up -d
```

### Verify Service Health

Check the status and health check state of all running containers:

```bash
docker compose ps
```

Both `streamline-postgres` and `streamline-redis` should report `(healthy)`.

### View Logs

Stream logs from all containers or a specific service:

```bash
# All containers
docker compose logs -f

# PostgreSQL only
docker compose logs -f postgres

# Redis only
docker compose logs -f redis
```

### Stop Infrastructure

Stop the containers while preserving volume data:

```bash
docker compose down
```

### Reset Database & Data Volumes

If you need to wipe local database state and re-initialize volumes from scratch:

```bash
docker compose down -v
```

---

## Running Applications

### Run Full Monorepo in Development Mode

Starts both `@streamline/web` and `@streamline/api` concurrently via Turborepo:

```bash
pnpm dev
```

- **Frontend (Web):** `http://localhost:3000`
- **Backend (API):** `http://localhost:4000` (`API_PORT`)
- **Realtime (chat):** `http://localhost:4002` (`REALTIME_PORT`, health at `/health`)
- **API Health Check:** `http://localhost:4000/health`

### Run Applications Independently

You can run individual applications in separate terminals:

```bash
# Start API only (port 4000)
pnpm --filter @streamline/api dev

# Start Web frontend only (port 3000)
pnpm --filter @streamline/web dev
```

---

## Tests

- `pnpm test` runs every package's tests.
- **API and realtime tests** use their own database (`<database>_test`, created and migrated automatically by `apps/api/scripts/run-tests.mjs`; override with `TEST_DATABASE_URL`), so they never touch your dev data.
- **Web tests** call the running dev API (`NEXT_PUBLIC_API_URL`), so start `pnpm dev` first. Because `pnpm test` rebuilds shared packages, the dev API may restart at the start of a run; if web tests fail with connection errors, run `pnpm --filter @streamline/web test` again once the API is back up.

## Load tests and production

- Load testing: `docs/development/LOAD_TESTING.md` (`tests/load`).
- Production deployment and a local production smoke test: `docs/deployment/DEPLOYMENT.md`.
- API reference: http://localhost:4000/docs (OpenAPI at `/openapi.json`).

## Building and Code Quality Checks

Execute validation checks across the workspace using Turborepo:

```bash
# Type check all packages and apps
pnpm typecheck

# Lint all packages and apps
pnpm lint

# Check code formatting with Prettier
pnpm format:check

# Auto-format all files
pnpm format

# Build all packages and applications for production
pnpm build
```

---

## Definition of Done

A meaningful task is complete only when:

1. **Service Boundaries:** Implementation resides in the correct package or application.
2. **Type Safety:** `pnpm typecheck` succeeds without compilation errors.
3. **Linting & Formatting:** `pnpm lint` and `pnpm format:check` pass cleanly.
4. **Build Verification:** `pnpm build` succeeds across the workspace.
5. **Runtime Validation:** Health checks, endpoints, or services are verified with real commands.
6. **Change Logging:** `docs/development/CHANGELOG.md` is updated in the same task per `AGENTS.md` Rule 4.
7. **No Unrelated Changes:** Git diff contains only changes relevant to the task.
