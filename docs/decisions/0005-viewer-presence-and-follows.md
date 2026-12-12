# ADR-0005: Viewer Presence via HTTP Heartbeats, Follows, and Test Database Isolation

## Status

Accepted

## Date

2026-12-13

## Context

Phase 3 needs live viewer counts (shown to viewers and creators, used to rank discovery and to record peak audience), follows, and a clear reconnect experience. ADR-0002 already chose Redis heartbeat sets over connect/disconnect counters. The realtime service (Socket.io) arrives with chat in Phase 4, so presence cannot depend on it yet.

## Decision

1. **HTTP heartbeats.** The watch page calls `POST /streams/:id/viewers/heartbeat` every 10 s while a stream is LIVE. The API stores `viewers:<streamId>` as a Redis sorted set: member = viewer key, score = time of last heartbeat. A viewer counts while their last heartbeat is within `VIEWER_WINDOW_MS` (default 30 s); stale members are trimmed on write and the key expires on its own.
2. **Viewer keys:** `u:<userId>` for signed-in viewers (counted once across tabs/devices), `a:<clientId>` for anonymous viewers (a random UUID per browser tab in `sessionStorage`). Heartbeats are rate limited per IP and stream (120/min).
3. **Counts in responses.** `StreamDTO` gains `viewerCount`, `peakViewers` and `reconnecting`. Counts are read with one pipelined `ZCOUNT` per response. With Redis down, counts read as 0 and heartbeats return `viewerCount: null`.
4. **Peak viewers** are persisted on `streams.peak_viewers` by the media sync loop (conditional update, never lowered) and reset when a new broadcast starts. Viewers are cleared when a broadcast ends.
5. **Discovery ranking.** LIVE listings sort by current viewers by default (`sort=recent` to opt out). Because counts live in Redis, matching live streams (up to 500) are ranked in memory, which is acceptable at the demonstrated scale (ADR-0002).
6. **Follows** use the existing `follows` table: `PUT`/`DELETE /users/:username/follow` (idempotent), `GET /users/:username` (channel profile), `GET /users/me/following`, and `GET /streams?following=true`.
7. **Reconnect experience.** `reconnecting = LIVE && disconnected_at IS NOT NULL` (the 15 s grace period from ADR-0003). Viewers see an overlay and the player is rebuilt when the creator returns; the Studio retries the WHIP connection automatically (up to 5 times, backoff 2-16 s).
8. **API tests use a dedicated database** (`<db>_test`, or `TEST_DATABASE_URL`) via `apps/api/scripts/run-tests.mjs`, which applies migrations first. A running dev server's media sync loop otherwise acted on test streams mid-test. `syncStreams` gained an optional `streamIds` scope so parallel test files do not interfere with each other.

## Alternatives Considered

### Socket.io presence now

Accurate disconnect detection, but adds the realtime service before chat needs it. Heartbeats can be replaced by socket presence in Phase 4 without changing the DTO.

### Connect/disconnect counters (INCR/DECR)

Drift on crashed tabs and network drops; rejected in ADR-0002.

### Storing counts in PostgreSQL

Write-heavy (one write per viewer per 10 s) for data that is only interesting while live.

## Consequences

### Positive

- Counts self-heal; no cleanup jobs.
- Signed-in viewers are not double counted.
- Peak audience is recorded without an analytics pipeline.

### Negative

- Up to about 30 s lag when a viewer leaves.
- Anonymous viewers in several tabs count several times.
- One HTTP request per viewer per 10 s (about 100 req/s per 1,000 viewers), acceptable at the demonstrated scale; Socket.io presence should replace it for large audiences.

### Risks

- In-memory ranking caps live listings at 500 streams per query.
- Heartbeats can be forged by scripted clients (rate limiting reduces, but does not prevent, inflation).

## Affected Components

- `apps/api` (`modules/viewers`, `modules/users`, `modules/streams`, `modules/media/media.sync.ts`, `scripts/run-tests.mjs`)
- `packages/database` (migration `20261213090000_add_stream_peak_viewers`), `packages/types`, `packages/validation`
- `apps/web` (watch, studio, discover, browse, overview, following, channel pages)

## Follow-up

- Move presence to Socket.io with chat in Phase 4.
- Viewer-count based ladder policy (ADR-0004 follow-up).
