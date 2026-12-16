# Development guide

Day-to-day work on StreamLine: where code lives, how to run parts of the system, change the
database, test and check your work. First-time setup is in
[`docs/getting-started/INSTALLATION.md`](../getting-started/INSTALLATION.md).

## Repository layout

```text
apps/
  web/                 Next.js 14 app (port 3000): viewer, Creator Studio, Admin, settings, /docs
  api/                 Express REST API (port 4000): auth, streams, channels, moderation, admin
    src/modules/       One folder per domain (routes → controller → service)
    src/openapi.ts     OpenAPI spec; every route must be listed (a test enforces it)
    src/cli/           Operator commands: create-admin, reset-password
    tests/             node:test + supertest suites

services/
  realtime/            Socket.IO chat, presence, notification fan-out (port 4002)
  media/transcoder/    FFmpeg ABR ladder, live HLS, thumbnails, recordings (runs in Docker)
  media/ingest/        reserved (ingest is MediaMTX configuration)
  media/recorder/      reserved (recording lives in the transcoder)
  analytics/           reserved (analytics lives in the API)

packages/
  database/            Prisma schema, migrations and client (@streamline/database)
  auth/                Password hashing, JWT and publish tokens (@streamline/auth)
  types/               Shared TypeScript contracts used by web, API and realtime
  validation/          Shared Zod schemas
  config/              Shared tsconfig and ESLint configuration
  ui/, utils/          reserved

infrastructure/        mediamtx.yml, nginx HLS origin template, Caddyfile, production Dockerfile
scripts/media/         test-publish.sh (synthetic RTMP feed)
tests/load/            Load-testing tools (see LOAD_TESTING.md)
docs/                  This documentation (index: docs/README.md)
```

Placeholders are documented in [`SERVICES.md`](../architecture/SERVICES.md#placeholder-folders).
Don't add code to a reserved folder without discussing it first (see `AGENTS.md`).

## Running things

| What                            | Command                                              |
| ------------------------------- | ---------------------------------------------------- |
| Infrastructure (Docker)         | `docker compose up -d`                               |
| Everything else                 | `pnpm dev` (web, API, realtime and package watchers) |
| Only the API                    | `pnpm --filter @streamline/api dev`                  |
| Only the web app                | `pnpm --filter @streamline/web dev`                  |
| Only realtime                   | `pnpm --filter @streamline/realtime dev`             |
| Transcoder after code changes   | `docker compose up -d --build transcoder`            |
| HLS origin after config changes | `docker compose up -d --force-recreate hls-origin`   |
| MediaMTX after config changes   | `docker compose up -d --force-recreate mediamtx`     |

- The web dev server writes to `apps/web/.next-dev`. Delete that folder if routes behave oddly
  after moving files.
- Changes to `packages/*` are rebuilt by their watchers during `pnpm dev`. If the API can't see a
  new export, run `pnpm build`.
- Useful URLs: API docs http://localhost:4000/docs, Mailpit http://localhost:8025, MinIO console
  http://localhost:9001.

## Database changes

1. Edit `packages/database/prisma/schema.prisma`.
2. Create a migration:
   ```bash
   pnpm db:migrate:dev --name <short_description>
   ```
   This writes `packages/database/prisma/migrations/<timestamp>_<name>/migration.sql`, applies it
   and regenerates the client.
3. Rebuild the shared packages if types changed: `pnpm build`.
4. Commit the schema and the migration folder together. Never edit a migration that is already on
   `main`; add a new one.

The `db:*` scripts load the root `.env` for Prisma, which otherwise only looks for a `.env` in
`packages/database`. For any other Prisma command, load it the same way:

```bash
cd packages/database && node --env-file=../../.env node_modules/prisma/build/index.js <command>
```

If `migrate dev` reports drift and wants to reset your database, your local database differs from
the migration history. Either reset it (`… migrate reset` with the command above, which deletes
local data) or generate the SQL without touching your data:

```bash
cd packages/database && node --env-file=../../.env node_modules/prisma/build/index.js migrate diff \
  --from-migrations prisma/migrations --to-schema-datamodel prisma/schema.prisma \
  --shadow-database-url postgresql://postgres:postgres@localhost:5434/streamline_shadow \
  --script > prisma/migrations/<timestamp>_<name>/migration.sql
```

(Create the `streamline_shadow` database first and drop it afterwards.) Conventions:
[`docs/database/DATABASE.md`](../database/DATABASE.md).

## Adding an API endpoint

1. Validate input with a Zod schema in `packages/validation`; put response types in `packages/types`.
2. Add the route, controller and service in the right `apps/api/src/modules/<domain>`.
3. Add it to `apps/api/src/openapi.ts`. The OpenAPI coverage test fails otherwise.
4. Add tests in `apps/api/tests`.
5. Add the client call in `apps/web/src/lib/api.ts`.

Conventions (response envelope, errors, auth, CSRF): [`docs/api/API_GUIDELINES.md`](../api/API_GUIDELINES.md).

## Tests

| Suite      | Command                                     | Needs                                                                                    |
| ---------- | ------------------------------------------- | ---------------------------------------------------------------------------------------- |
| All        | `pnpm test`                                 | Docker infrastructure; `pnpm dev` running for web tests                                  |
| API        | `pnpm --filter @streamline/api test`        | Postgres + Redis. Uses its own `<db>_test` database, created and migrated automatically. |
| Realtime   | `pnpm --filter @streamline/realtime test`   | Postgres + Redis (same test database)                                                    |
| Auth       | `pnpm --filter @streamline/auth test`       | nothing                                                                                  |
| Web        | `pnpm --filter @streamline/web test`        | `pnpm dev` running (calls the dev API)                                                   |
| Transcoder | `pnpm --filter @streamline/transcoder test` | nothing (FFmpeg is mocked)                                                               |

Tips:

- Test suites run in parallel against one database. Create your own users with unique names, don't
  change global settings, and poll for Redis events rather than sleeping.
- If tests start hitting rate limits, clear them:
  `docker exec streamline-redis sh -c "redis-cli --scan --pattern 'rl:*' | xargs -r redis-cli del"`.
- For media changes, also test end to end: go live from the browser (or
  `scripts/media/test-publish.sh`), watch in a second window, end the stream and play the replay.

## Code quality

```bash
pnpm format          # Prettier (write)
pnpm format:check    # Prettier (check, as in CI)
pnpm typecheck
pnpm lint
pnpm build
```

CI (`.github/workflows/ci.yml`) runs on Node 24 for every pull request: install, Prisma generate
and migrate, build, typecheck, lint, format check, all non-web tests, then the web tests against a
running API.

## Styling (web)

- The app uses its own CSS in `apps/web/src/styles/app.css`, scoped under `.sl-app` (ADR-0010).
  Reuse existing `sl-*` classes before adding new ones.
- Focused libraries: Radix primitives, lucide-react icons, sonner toasts, TanStack Query,
  Video.js 10, recharts, next-themes. Don't add a UI framework.
- Dark theme by default with a light theme; a single mint accent; no gradients or shadows.

## Definition of done

1. The code lives in the package or app that owns it.
2. `pnpm typecheck`, `pnpm lint`, `pnpm format:check` and `pnpm build` pass.
3. Tests are added or updated and pass.
4. The behaviour is checked for real (in the browser, with curl, or end to end for media).
5. Docs are updated when behaviour, setup or architecture changes. Decisions get an ADR.
6. `docs/development/CHANGELOG.md` has an entry (see `AGENTS.md` Rule 4).
7. The diff contains nothing unrelated.
