# Deploying StreamLine

StreamLine ships as Docker images and a single Compose file (`docker-compose.prod.yml`). One server with Docker is enough to run everything; the media services can be split onto a second server later (see "Scaling out"). Design notes: `docs/decisions/0008-production-deployment-topology.md`.

## What runs

| Service                      | Image / source                                                  | Public?                                                                         |
| ---------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------- |
| `edge`                       | Caddy 2 (automatic HTTPS)                                       | 80, 443                                                                         |
| `web`                        | `infrastructure/docker/Dockerfile` → `web` (Next.js standalone) | via edge `/`                                                                    |
| `api`                        | Dockerfile → `api`                                              | via edge `/api`                                                                 |
| `realtime`                   | Dockerfile → `realtime`                                         | via edge `/socket.io`                                                           |
| `migrate`                    | Dockerfile → `migrate` (runs once)                              | no                                                                              |
| `mediamtx`                   | `bluenviron/mediamtx`                                           | RTMP 1935, WebRTC ICE 8189 (UDP+TCP); WHIP and passthrough HLS via edge `/live` |
| `transcoder`                 | `services/media/transcoder`                                     | no                                                                              |
| `hls-origin`                 | nginx                                                           | via edge `/hls`, `/vod`                                                         |
| `postgres`, `redis`, `minio` | official / community images                                     | no                                                                              |

Everything browsers use is on **one origin** (e.g. `https://stream.example.com`), so the HttpOnly session cookie works for the web app, the API and the chat socket.

## Requirements

- A Linux server with Docker Engine + Compose v2 (4+ vCPU, 8 GB RAM recommended for a few concurrent multi-quality streams; see `docs/development/LOAD_TESTING.md` for sizing).
- A domain name pointing (A/AAAA record) at the server.
- Open ports: **80, 443** (HTTP/HTTPS), **1935/tcp** (RTMP, only if you allow OBS), **8189/udp and 8189/tcp** (WebRTC ICE for browser publishing).

## First deployment

```bash
git clone https://github.com/itzshikharofficial12/re-Streamline.git && cd re-Streamline
cp .env.production.example .env.production
# edit .env.production: PUBLIC_HOST, PUBLIC_URL and every secret (openssl rand -base64 32)
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
docker compose -f docker-compose.prod.yml --env-file .env.production ps
```

- `migrate` applies database migrations and exits; `api` and `realtime` start after it succeeds.
- Caddy obtains a certificate for `PUBLIC_HOST` automatically on first request.
- Create an admin account: `docker compose -f docker-compose.prod.yml --env-file .env.production exec api node apps/api/dist/cli/create-admin.js you@example.com yourname` is not available in the pruned image; instead sign up in the web app and promote it:
  `docker compose -f docker-compose.prod.yml --env-file .env.production exec postgres psql -U postgres -d streamline -c "update users set role='SUPER_ADMIN' where email='you@example.com'"`
  The first account should be a **super admin**. From then on, add more admins and super admins in the web app (Admin console → Staff & roles), by email; no database access is needed. Locally: `pnpm --filter @streamline/api create-admin <email> <username> --super`.

## Updating

```bash
git pull
docker compose -f docker-compose.prod.yml --env-file .env.production up -d --build
```

Migrations run automatically before the new API starts. Media in flight (live streams) is interrupted while `mediamtx`/`transcoder` restart; avoid updating during broadcasts.

## Configuration reference

| Variable                                                                                                       | Purpose                                                                                                                                                                                                                                                                                                               |
| -------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_HOST`, `PUBLIC_URL`                                                                                    | Public hostname and base URL (used for HTTPS, cookies/CSRF, playback and WHIP URLs, and baked into the web bundle at build time — rebuild `web` after changing)                                                                                                                                                       |
| `JWT_SECRET`, `MEDIA_AUTH_SECRET`, `HLS_SIGNING_SECRET`, `POSTGRES_PASSWORD`, `S3_ACCESS_KEY`, `S3_SECRET_KEY` | Secrets (required)                                                                                                                                                                                                                                                                                                    |
| `COOKIE_SECURE`                                                                                                | `true` in production (HTTPS)                                                                                                                                                                                                                                                                                          |
| `TRUST_PROXY`                                                                                                  | Proxies allowed to set `X-Forwarded-For` (client IP for rate limits and the sessions list). Default: loopback + private networks (the bundled Caddy edge). Behind another load balancer, set its address or subnet; `false` if nothing sits in front of the API. Never expose the API port directly with the default. |
| `LADDER_MAX_JOBS`                                                                                              | Concurrent multi-quality ladders (≈ 1 CPU core each at 720p30)                                                                                                                                                                                                                                                        |
| `LIVE_DVR_SECONDS`                                                                                             | Live rewind window kept in each ladder playlist (default 1200 = 20 min). Disk on the HLS volume ≈ window × ladder bitrate per live stream (about 0.7 GB at 20 min), so 20 streams need roughly 14 GB                                                                                                                  |
| `RECORDING_ENABLED`                                                                                            | Archive broadcasts to MinIO                                                                                                                                                                                                                                                                                           |
| `RTMP_PORT`, `WEBRTC_ICE_PORT`, `EDGE_HTTP_PORT`, `EDGE_HTTPS_PORT`                                            | Host ports                                                                                                                                                                                                                                                                                                            |
| `SITE_ADDRESS`                                                                                                 | Caddy site address override (local smoke tests: `http://localhost:8088`)                                                                                                                                                                                                                                              |

## Local production smoke test

Runs the production images on your machine without a domain or TLS, on ports that do not clash with the dev stack:

```bash
cat > /tmp/smoke.env <<'EOF'
PUBLIC_HOST=localhost
PUBLIC_URL=http://localhost:8088
SITE_ADDRESS=http://localhost:8088
COOKIE_SECURE=false
JWT_SECRET=smoke_test_secret_value_that_is_long_enough_123456
MEDIA_AUTH_SECRET=smoke_media_secret
HLS_SIGNING_SECRET=smoke_hls_signing_secret
POSTGRES_PASSWORD=smoke_pg_password
S3_ACCESS_KEY=smokeaccess
S3_SECRET_KEY=smokesecretkey123
RTMP_PORT=1936
WEBRTC_ICE_PORT=8190
EDGE_HTTP_PORT=8081
EDGE_HTTPS_PORT=8444
EOF
docker compose -f docker-compose.prod.yml --env-file /tmp/smoke.env up -d --build
open http://localhost:8088
docker compose -f docker-compose.prod.yml --env-file /tmp/smoke.env down -v   # clean up
```

Building the images needs roughly 6-8 GB of free disk space.

## Operations

- **Logs:** `docker compose -f docker-compose.prod.yml --env-file .env.production logs -f api` (or `realtime`, `transcoder`, `mediamtx`, `edge`).
- **Health:** `https://<host>/api/health`; realtime exposes `/health` on its container port.
- **Backups:** PostgreSQL (`pg_dump`), and the `minio_data` volume (recordings). Redis holds only ephemeral state (viewer counts, chat limits, ladder state).
- **API documentation:** `https://<host>/api/docs` (OpenAPI at `/api/openapi.json`).

## Scaling out

- **Media server:** run `mediamtx`, `transcoder` and `hls-origin` on a second host (they scale with concurrent streams, not with web traffic). Point `MEDIAMTX_API_URL`, `MTX_AUTHHTTPADDRESS` and `API_INTERNAL_URL` across the private network, and route `/hls`, `/vod` and `/live` at the edge to that host.
- **CDN:** put a CDN in front of `/hls/*` and `/vod/*` (segments are cacheable; playlists are `no-cache`).
- **More app instances:** `api` and `realtime` are stateless apart from Redis; run several behind the edge (Socket.IO uses the Redis adapter). The API's media sync loop is idempotent but would run on every instance (ADR-0003 risk).

## Logs and error monitoring

- The API and realtime services write structured JSON logs to stdout using Pino.
- Read them with `docker compose -f docker-compose.prod.yml logs -f api realtime`.
- Each API response carries an `X-Request-Id` header. Unexpected 500 responses include that id as `error.requestId`, so you can find the matching log line from a user's report.
- Set `LOG_LEVEL` (`debug`/`info`/`warn`/`error`) to change verbosity.
- Set `SENTRY_DSN` to send unexpected errors, unhandled rejections and crashes to Sentry. This covers the API and realtime services, with no tracing by default. Monitoring is off when `SENTRY_DSN` is empty.
