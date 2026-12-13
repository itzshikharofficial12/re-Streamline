# Streamline Roadmap

Status of the plan agreed on 2026-12-12 (see ADR-0002). Work focus: backend and streaming first; the current web UI is a placeholder and will be redesigned after the streaming and backend are working.

## Done

- Monorepo, CI, lint/format/typecheck tooling
- Docker Compose: PostgreSQL 16, Redis 7
- Auth: signup, login, rotating refresh sessions, rate limiting
- Waitlist, landing page, auth pages, basic dashboard
- `User.role` (USER/ADMIN), `reset-password` and `create-admin` CLIs

## Phase 1 — Foundations and HLS proof of concept

1. Prisma models: `Stream`, `StreamKey`, `Follow`, `Category`/tags (migration)
2. Docker Compose: add MinIO and MediaMTX
3. Standalone FFmpeg proof: local file to multi-quality HLS, played with hls.js
4. Streams API: create/update/list/get, ownership checks, stream-key issue/rotate

## Phase 2 — Live ingest (critical path)

Status: complete. Browser (WHIP) and RTMP publishing verified end to end; FFmpeg ladder (720p/480p/360p) live with passthrough fallback. See ADR-0003 and ADR-0004. OBS has been exercised with an FFmpeg RTMP feed, not with the OBS application itself.

1. MediaMTX config: WHIP and RTMP ingest, key auth callback to the API
2. Stream lifecycle events (publish/unpublish/reconnect) from MediaMTX to the API
3. HLS from MediaMTX (single quality), served via Nginx origin
4. Viewer watch page with hls.js
5. Browser Creator Studio publishing via WHIP
6. FFmpeg worker for the multi-quality ladder

## Phase 3 — Viewer experience and creator dashboard APIs

Status: done (see ADR-0005). Live viewer counts (Redis heartbeats) and peak viewers, discovery ranked by viewers ("trending"), follows with a real Following page and channel pages, reconnect overlay for viewers and automatic WHIP reconnect in the Studio. Search, tags and categories shipped earlier.

## Phase 4 — Chat and moderation

Status: done (ADR-0006). `services/realtime` (Socket.IO + Redis adapter), batched chat persistence, chat panel on the watch page and in the Studio, per-channel moderators, timeouts/bans, slow mode, followers-only chat, link blocking, rate limiting, Moderation page. Presence still uses HTTP heartbeats.

## Phase 5 — Recording, VOD, analytics

Status: done (ADR-0007). Ladder segments archived to MinIO with VOD playlists and a Replay player; Recordings page (publish/hide/delete); creator analytics (per-minute buckets, unique viewers, chat, followers) with charts; in-app notifications (go-live, new follower, recording ready) pushed live with badge and toast.

## Phase 6 — Hardening and delivery

Status: done (ADR-0008). CI on every PR; OpenAPI spec + docs page with a coverage test; production Docker images, Caddy edge and `docker-compose.prod.yml` smoke-tested end to end; load-test tooling with results in `LOAD_TESTING.md` (6 streams, 300 viewers, 200 chat users on one laptop). Not done: deployment to a public server (needs the owner's server and domain) and a multi-host load test.

UI: the approved v2 design (app shell, light/dark) is implemented for all built features; unbuilt features show "coming soon" pages.

## Deferred

OAuth login, email/push notifications, dedicated analytics store.
