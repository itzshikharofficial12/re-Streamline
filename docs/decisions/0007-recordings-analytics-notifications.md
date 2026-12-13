# ADR-0007: Recordings (VOD), Creator Analytics and Notifications

## Status

Accepted

## Date

2026-12-13

## Context

Phase 5 covers PRD 6.9 (recording & playback), 6.10/6.11 (creator dashboard and streaming analytics) and 6.12 (notifications). The phase plan says: keep the HLS segments already produced, generate a VOD manifest, compute analytics with simple PostgreSQL aggregation, and send at least in-app notifications when followed creators go live.

## Decision

### Recordings

1. **The transcoder records its own ladder.** On every tick, `services/media/transcoder/src/recorder.ts` reads each rendition's live playlist, uploads segments it has not seen to `recordings/<recordingId>/<rendition>/<seq>.ts` in MinIO/S3, and maintains VOD playlists (`EVENT` while recording, uploaded every 30 s; `VOD` + `#EXT-X-ENDLIST` when final). FFmpeg's master playlist is reused as the VOD master. No second encode and no local archive copy.
2. **The API owns recording identity and lifecycle.** The worker calls `POST /internal/media/recordings/start` (shared media secret) to get the recording id for the creator's current broadcast (idempotent; a reconnect inside the same broadcast continues the same recording with an `#EXT-X-DISCONTINUITY`). After the ladder has been gone for 20 s it uploads final playlists and calls `/complete`; the API answers `409` while the same broadcast is still live (creator reconnecting), `200` once it ended, `404` if the recording was deleted. Recordings never completed (worker down) become `FAILED` 30 min after the stream ended.
3. **Delivery through the HLS origin.** Nginx proxies `/vod/<id>/…` to MinIO. The bucket policy (set by the transcoder at start) allows anonymous `GetObject` on `recordings/*` only; segments are cached as immutable, playlists are `no-cache`.
4. **Visibility:** READY + published recordings of PUBLIC streams are listed; UNLISTED are reachable by link; creators always see their own and can hide (`published: false`) or delete them (objects removed from storage).

### Analytics

5. **Per-minute buckets** (`stream_metric_buckets`) are upserted by the existing media sync loop (every 2 s) for live streams: max viewers, sum of samples and sample count (→ average), and reconnect count. "Watch time" is the sum over minutes of the average viewers (viewer-minutes).
6. **Unique viewers** are Redis HyperLogLogs per stream per UTC day (`uv:<streamId>:<day>`), fed by the viewer heartbeat; ranges are answered with a `PFCOUNT` union.
7. **Engagement** (chat messages, chatters, new followers) is aggregated from existing tables at read time. A broadcast is a run of minute buckets with gaps under 5 minutes.

### Notifications

8. **Stored in PostgreSQL** (`notifications`): `LIVE` (fan-out to followers when a PUBLIC stream goes live; not repeated for the same stream within 30 min), `NEW_FOLLOWER`, `RECORDING_READY`.
9. **Pushed live** through the realtime service: the API publishes `{ userIds, notification }` on Redis `streamline:notifications`; every realtime instance emits `notification:new` to `user:<id>` rooms of its own sockets. The web app shows an unread badge and a toast.

## Alternatives Considered

- **MediaMTX built-in recording:** simpler, but records only the source quality and from inside the MediaMTX container; replays would lose the quality ladder.
- **Separate recording FFmpeg process:** doubles CPU per stream.
- **Analytics store (ClickHouse/TimescaleDB):** deferred per ADR-0002; minute buckets keep row counts small (≈1,440 rows per stream-day).
- **Email/push notifications:** deferred (PRD stretch goal).

## Consequences

### Positive

- Replays have the same 720p/480p/360p ladder as live, at no extra encoding cost.
- Recording survives reconnects and worker restarts mid-broadcast (segments are already in storage).
- Analytics and notifications reuse existing infrastructure (sync loop, Redis, realtime service).

### Negative

- Only streams that get a ladder slot are recorded (`LADDER_MAX_JOBS`), and the first few seconds (probe + FFmpeg start-up) are missing from replays.
- Recordings of PRIVATE streams are hidden from listings but the object URLs are not signed.
- Live notification fan-out writes one row per follower synchronously in the sync loop.

### Risks

- If the worker crashes, in-memory playlist state is lost; the last uploaded EVENT playlist (≤30 s old) remains but the recording is marked FAILED.
- Large follower counts (10k+) should move fan-out to a background job.

## Affected Components

- `services/media/transcoder` (`recorder.ts`, `storage.ts`, worker hooks), `infrastructure/nginx/hls-origin.conf`, `docker-compose.yml`
- `apps/api` (`modules/recordings`, `modules/analytics`, `modules/notifications`, media sync, viewers, follows, internal endpoints, `lib/storage.ts`)
- `services/realtime` (notification delivery)
- `apps/web` (Recordings, Replay, Analytics, Notifications pages; badge/toast; replays on Discover, channel and ended watch pages)
- `packages/database` (migration `20261213150000_add_recordings_metrics_notifications`), `packages/types`, `packages/validation`
