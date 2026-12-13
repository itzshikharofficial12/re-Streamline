# ADR-0008: Production Deployment Topology, CI and API Documentation

## Status

Accepted

## Date

2026-12-13

## Context

Phase 6 delivers a deployable platform (PRD: "Deployed streaming platform", deployment and API documentation). In development each service has its own port; in production browsers must use HTTPS, and the HttpOnly session cookie must reach the API and the chat socket. The project needed CI, which did not exist.

## Decision

1. **One public origin behind Caddy.** `docker-compose.prod.yml` puts Caddy (automatic HTTPS) in front of everything and routes by path: `/api/*` → API (prefix stripped), `/socket.io/*` → realtime, `/hls/*` and `/vod/<id>/*.m3u8|ts` → HLS origin, `/live/<user>/whip` → MediaMTX WHIP, other `/live/*` → MediaMTX passthrough HLS, everything else → web. `/api/internal/*` returns 404 at the edge. Only RTMP (1935) and WebRTC ICE (8189 UDP/TCP) are exposed directly.
2. **Cookie scope follows the public path.** The refresh cookie path is `${API_PUBLIC_PATH}/auth` (`/api/auth` in production); without this, browsers would never send the refresh cookie behind the `/api` prefix.
3. **Images:** one multi-target Dockerfile (`api`, `realtime`, `migrate`, `web`); install, Prisma generate and build run in one layer (avoids an EIO failure seen with Prisma's engine cache across layers on Docker Desktop). Web uses Next.js standalone output; `NEXT_PUBLIC_*` are build arguments. Migrations run as a one-off service that the API and realtime wait for.
4. **CI:** GitHub Actions with Postgres and Redis services runs install, migrate, build, typecheck, lint, format check and all test suites (web tests against a started API). Turbo's strict environment mode required declaring runtime variables (`globalPassThroughEnv`) and `NEXT_PUBLIC_*` build inputs in `turbo.json`.
5. **OpenAPI 3.1** is maintained in code (`apps/api/src/openapi.ts`), served at `/openapi.json` with a Redoc page at `/docs`; a test fails if any Express route is undocumented or a documented route no longer exists.

## Alternatives Considered

- **Separate subdomains per service** (api., chat., media.): needs a parent-domain cookie and CORS everywhere; path routing on one origin is simpler and safer.
- **Nginx as the edge:** works, but Caddy's automatic certificate management removes a manual step for self-hosters.
- **Generating OpenAPI from Zod schemas:** less duplication, but a new dependency and refactor of every controller; the coverage test keeps the hand-maintained spec honest.
- **Kubernetes manifests:** premature for the demonstrated scale.

## Consequences

### Positive

- A single command deploys the full platform with HTTPS; a local smoke test uses the same images.
- CI catches environment, build and contract regressions on every PR.

### Negative

- `NEXT_PUBLIC_*` are baked at build time: changing the public URL requires rebuilding `web`.
- The API and realtime images include the whole pruned workspace (~1.4 GB); a leaner per-service bundle is possible later.
- Single-host Compose has no zero-downtime deploys.

### Risks

- WebRTC publishing needs the server's public address in `MTX_WEBRTCADDITIONALHOSTS` and open UDP/TCP 8189; restrictive networks may still need a TURN server.

## Affected Components

- `docker-compose.prod.yml`, `.env.production.example`, `infrastructure/docker/Dockerfile`, `infrastructure/caddy/Caddyfile`, `.dockerignore`
- `.github/workflows/ci.yml`, `turbo.json`
- `apps/api` (`openapi.ts`, cookie path, heartbeat rate limit), `apps/web/next.config.mjs`
