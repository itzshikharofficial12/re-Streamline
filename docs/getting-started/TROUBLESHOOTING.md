# Troubleshooting

Common problems when running StreamLine locally, with fixes. If yours isn't here, check the
logs first: the `pnpm dev` terminal (web, API, realtime) and `docker compose logs -f <service>`.

## Install and start-up

**`Cannot find module '.prisma/client'` or `@prisma/client did not initialize yet`**
The Prisma client hasn't been generated. Run
`pnpm db:generate` (again after any `schema.prisma` change).

**`Cannot find module '@streamline/types'` (or validation/auth/database) when starting `pnpm dev`**
The shared packages haven't been built. Run `pnpm build` once.

**`Environment variable not found: DATABASE_URL` from Prisma**
The Prisma CLI only reads a `.env` inside `packages/database`. Use the root scripts, which load
the root `.env`: `pnpm db:migrate`, `pnpm db:migrate:dev`, `pnpm db:generate`. For other
Prisma commands see [DEVELOPMENT.md](../development/DEVELOPMENT.md#database-changes).

**`EADDRINUSE` / `port is already allocated`**
Something else is on that port. Find it with `lsof -i :<port>` and stop it, or change the port in
`.env` (see [REQUIREMENTS.md](REQUIREMENTS.md#free-ports-local-development)). A common cause is a
local Postgres on 5432 or Redis on 6379.

**`P1001: Can't reach database server`**
Postgres isn't running or `DATABASE_URL` points at the wrong port. Check `docker compose ps` and that
`DATABASE_URL` uses `POSTGRES_PORT` (5434 by default).

**`The table … does not exist` or a column is missing**
Migrations haven't been applied: `pnpm db:migrate`.

**The web app shows an old page after you moved or renamed routes**
Stop `pnpm dev`, delete `apps/web/.next-dev` and start it again.

## Accounts and email

**Where is the verification / password-reset email?**
In Mailpit: http://localhost:8025. Nothing is sent to a real inbox locally.

**`Too many requests` while testing sign-up or log-in**
Rate limits are stored in Redis. Clear them:
`docker exec streamline-redis sh -c "redis-cli --scan --pattern 'rl:*' | xargs -r redis-cli del"`.

**I need an admin account**
`pnpm create-admin you@example.com yourname --super`.

## Going live

**The browser won't ask for camera access**
Browsers only allow camera and microphone on `https://` or `http://localhost`. Use
`http://localhost:3000`, not your machine's LAN IP. Check the site permissions in the address bar.

**Browser publishing connects, then fails (WebRTC)**

- MediaMTX must be running: `docker compose ps mediamtx`.
- Port 8189 (UDP and TCP) must be free; a VPN or firewall can block it. TCP fallback is already
  enabled in `infrastructure/mediamtx/mediamtx.yml`.
- Look at `docker compose logs -f mediamtx` while you click Go live.

**`publish not authorized` / the broadcast is rejected**
MediaMTX asks the API whether the publish is allowed. Check:

- the API is running on the port in `API_PORT`. MediaMTX reads this from `.env` when the
  container starts, so recreate it after changing the port: `docker compose up -d --force-recreate mediamtx`.
- `MEDIA_AUTH_SECRET` is the same for the API and MediaMTX (both read `.env`).
- for OBS, the stream key is current. Generating a new key invalidates the old one.

**The stream is live but the player keeps loading**

- The transcoder needs a few seconds to write the first segments. Check
  `docker compose logs -f transcoder`.
- `HLS_SIGNING_SECRET` must match between the API and the HLS origin. After changing it, recreate
  both: `docker compose up -d --force-recreate hls-origin transcoder`, then restart `pnpm dev`.
- On small machines, lower `LADDER_MAX_JOBS` so FFmpeg isn't starved of CPU.

**No replay after the stream ended**

- `RECORDING_ENABLED` must be `true`.
- MinIO must be healthy: `docker compose ps minio`.
- The transcoder logs show the upload. The replay appears once its status becomes READY.

**Images (avatars, thumbnails, banners) don't load**
They are served by the HLS origin at http://localhost:8080/img/…. After editing
`infrastructure/nginx/hls-origin.conf.template`, run
`docker compose up -d --force-recreate hls-origin`.

## Tests

**API or realtime tests fail to connect to the database**
They use a separate `<database>_test` database that is created and migrated automatically. Postgres
must be running. Override it with `TEST_DATABASE_URL` if needed.

**Web tests fail with connection errors**
Web tests call the running dev API. Start `pnpm dev` first, wait for the API to be up, then run
`pnpm --filter @streamline/web test`.

## Starting over

To wipe all local data (database, Redis, stored files, live segments):

```bash
docker compose down -v
docker compose up -d
pnpm db:migrate
pnpm create-admin you@example.com yourname --super
```
