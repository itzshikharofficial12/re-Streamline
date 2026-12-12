# ADR-0002: Stack Alignment and Live Delivery Decisions

## Status

Accepted

## Date

2026-12-12

## Context

The PRD and the "Development Phases & Tech Stack" document describe a Next.js-centric stack (Route Handlers, NextAuth, Socket.io inside the web app, OBS/RTMP as the primary ingest, live HLS pushed straight to S3). The repository has diverged in places: a separate Express API, custom JWT auth, a Turborepo monorepo and a browser-first publishing direction (ADR-0001). The PRD states that technology decisions belong to the engineering team. This ADR reconciles the documents and records the decisions for the streaming and backend work. The project is currently developed by a single engineer, so scope is deliberately constrained.

## Decision

1. **Separate API retained.** `apps/api` (Express) remains the backend. `apps/web` does not own business logic. Custom JWT auth with rotating refresh sessions (Milestone 2) is retained; NextAuth/Auth.js is not adopted. OAuth login is deferred.
2. **REST + shared Zod schemas.** tRPC is not adopted. API contracts live in `packages/validation` and `packages/types`; an OpenAPI document will be produced for the PRD's API documentation deliverable.
3. **Browser-first publishing (confirms ADR-0001).** Creators go live from the browser (`getUserMedia()`) via WHIP into MediaMTX. OBS/RTMP is supported as an optional secondary ingest on the same MediaMTX path, using per-stream keys.
4. **Single-quality HLS first, ABR ladder second.** MediaMTX's built-in HLS output is used to deliver the first working end-to-end stream with no FFmpeg. FFmpeg workers then add the multi-quality ladder (high/medium/low). The ladder may be limited to streams that reach a viewer threshold to control CPU cost.
5. **Live segments are served from an origin, not directly from S3.** Live HLS is written to local disk and served by Nginx (CDN-fronted later). Segments are uploaded to MinIO/S3 for recording and VOD. This amends the stack document's "live HLS pushed to MinIO".
6. **Viewer counts use Redis heartbeat sets** (per-stream set with expiring members), not increment/decrement on connect/disconnect, to avoid drift on unclean disconnects.
7. **Realtime:** Socket.io with the Redis adapter for fan-out. Chat persistence to Postgres is batched.
8. **Analytics:** PostgreSQL with time-bucketed rollup tables plus Redis counters. A dedicated analytics store (ClickHouse/TimescaleDB) is deferred until load testing shows a need.
9. **Roles:** a global `User.role` (`USER`/`ADMIN`) exists for platform operators (added in migration `20261212160000_add_user_role`). Per-channel moderators will use a separate table.
10. **Scale targets are design targets.** Components are designed to scale out independently, but the demonstrated target for Phase 6 load testing is roughly 20-50 concurrent streams and a few thousand simulated viewers. The PRD figures (500+ streams, 50,000+ viewers) are not claimed.
11. **Deferred:** notifications (beyond the in-app minimum), OAuth login, email delivery, a dedicated analytics store, the final UI redesign.

## Alternatives Considered

### Next.js monolith (as in the stack document)

Fewer deployables, but discards working, tested auth and the existing service boundaries, and couples chat and API scaling to the web tier.

### Live HLS served directly from S3/MinIO

Simple, but adds latency and a per-segment object-store request on the hot path. Better used for archives.

### Always run a full FFmpeg ladder for every stream

Matches the PRD wording but is CPU-prohibitive at the stated scale.

## Consequences

### Positive

- Builds on code that already exists and is tested.
- A working end-to-end stream is reachable earlier, with FFmpeg risk isolated to a later step.
- Cost and complexity scale with real demand.

### Negative

- Two sources of truth for the stack until the README and stack document are updated.
- HLS adds roughly 2-6 seconds of viewer latency (lower with LL-HLS).

### Risks

- WHIP through MediaMTX from browsers behind restrictive NATs may need TURN/ICE configuration.
- Single-engineer capacity: the media pipeline (Phase 2) is the critical path.

## Affected Components

- `apps/api`, `apps/web`, `services/media/*`, `services/realtime`, `services/analytics`
- `packages/database`, `infrastructure/`

## Follow-up

- Update README technology section to match once Phase 2 is validated.
- Write an ADR when the ABR ladder policy (viewer threshold) is implemented.
