# Streamline Roadmap

Status of the plan agreed on 2026-12-12 (see ADR-0002). Phases 1–6 built the backend and streaming pipeline first; the UI was then redesigned page by page (see "After Phase 6"). Details of every change are in [`CHANGELOG.md`](CHANGELOG.md).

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

## After Phase 6 — launch readiness and UI redesign

Status: done.

- Launch blockers: signed live playback (ADR-0009), email verification and password reset over
  SMTP, legal pages, reporting.
- UI foundation (ADR-0010) and the super admin / staff roles with audit log (ADR-0011).
- Page-by-page redesign: viewer home at `/`, Following, watch page, Creator Studio (dashboard,
  stream manager, analytics, recordings), settings, channel page v2.
- Channel moderation suite with AutoMod, Shield Mode and unban requests (ADR-0012).
- Admin console v2 with suspensions, appeals, platform settings and the `/docs` help centre (ADR-0013).
- Replays: chat replay, resume, likes and views; live rewind (DVR).
- Transcoder: pinned output frame rate; replay masters list only complete renditions.

Not done: deployment to a public server.

## Next

See [`FEATURES.md` → Not built yet](../product/FEATURES.md#not-built-yet): trust & safety
workflows, 2FA, Explore redesign, replay comments/clips/chapters, screen sharing, and a final
mobile/accessibility pass.

## Deferred

OAuth login, push notifications, a dedicated analytics store.
