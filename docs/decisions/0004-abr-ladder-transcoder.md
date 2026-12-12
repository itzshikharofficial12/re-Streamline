# ADR-0004: Live Adaptive Bitrate Ladder (Transcoder Worker)

## Status

Accepted

## Date

2026-12-13

## Context

The PRD requires multiple quality options with smooth switching. Until now viewers received the creator's single upload quality through MediaMTX's built-in HLS. ADR-0002 decided that FFmpeg would add a multi-quality ladder in a second step, capped to control CPU cost, and that live segments would be served from an origin rather than straight from object storage.

## Decision

1. **Dedicated worker** `services/media/transcoder` (Node 24 running TypeScript directly, FFmpeg in the same container). It polls the MediaMTX control API every 2 s and keeps one FFmpeg process per ready `live/<username>` path.
2. **Input over internal RTSP.** The worker reads `rtsp://mediamtx:8554/live/<user>` (RTSP enabled in MediaMTX, TCP only, port not published to the host). RTSP carries both H.264 and Opus, so browser (WHIP) and OBS (RTMP) streams are handled the same way.
3. **Ladder** 720p / 480p / 360p (2.8 / 1.4 / 0.6 Mbps H.264, AAC 128 kbps), 2 s segments, keyframes forced at every segment boundary on every rung, 6-segment sliding window. Rungs taller than the source are dropped (`pickRenditions`), so nothing is upscaled.
4. **Origin:** output goes to a shared Docker volume served by Nginx (`hls-origin`, port 8080) with `no-cache` playlists and short-cached segments.
5. **Handoff through Redis.** When every rendition playlist has at least two segments, the worker writes `ladder:<username>` (renditions, start time) with a 10 s TTL, refreshed while healthy. The API reads it (one `MGET` per response) and sets `playbackUrl` to the ladder's `master.m3u8` and `qualities` to the rung names. With no key, playback stays on the MediaMTX passthrough (`qualities: ["source"]`).
6. **Cap and resilience.** At most `LADDER_MAX_JOBS` (default 4) concurrent ladders; other live streams keep the passthrough. Crashed FFmpeg processes restart with exponential backoff (2 s up to 30 s). Files are deleted when a stream ends and on worker start.
7. **MediaMTX `webrtcTrackGatherTimeout: 10s`.** Found during validation: browser H.264 encoders can emit their first frame several seconds after connecting while congestion control ramps up, and with the 2 s default MediaMTX published the stream as audio-only.

## Alternatives Considered

### FFmpeg publishing each rung back into MediaMTX

Reuses MediaMTX's HLS server, but MediaMTX cannot produce one master playlist spanning several paths, so the API would have to synthesise one from session-specific playlist URLs.

### Ladder always on (no cap) / viewer-count threshold

Always-on is simplest but CPU grows linearly with streams. A viewer threshold needs viewer counts, which do not exist yet (Phase 3). The fixed cap is the interim policy.

### Transcoding inside the API process

Couples CPU-heavy work to request handling, contrary to ADR-0002.

## Consequences

### Positive

- Real adaptive streaming with a manual quality menu in the player.
- Ladder failures or a Redis outage degrade to single-quality playback instead of breaking playback.
- The worker is independently scalable and has no database access.

### Negative

- Ladder viewers are about 5-7 s behind (standard HLS) versus about 1-2 s on the low-latency passthrough.
- The first ~6-10 s after going live are served by the passthrough; the player reloads once when the ladder becomes ready.
- About 0.7 CPU core per 720p30 ladder on the development machine.

### Risks

- One worker instance with a local volume; multiple workers would need path sharding and a shared or replicated origin.
- MPEG-TS segments; LL-HLS / fMP4 ladders would reduce latency but add complexity.

## Affected Components

- `services/media/transcoder`, `infrastructure/nginx/hls-origin.conf`, `infrastructure/mediamtx/mediamtx.yml`, `docker-compose.yml`
- `apps/api` (`lib/redis.ts`, `modules/media/ladder.state.ts`, streams DTO), `packages/types`
- `apps/web` watch page quality menu

## Follow-up

- Viewer-count based ladder policy after Phase 3 viewer counts.
- Recording (Phase 5) can archive ladder segments to MinIO.
