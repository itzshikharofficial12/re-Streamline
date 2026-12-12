# ADR-0003: Publisher Authorisation and Stream Lifecycle Sync

## Status

Accepted

## Date

2026-12-12

## Context

Phase 2 connects creators to viewers: a creator goes live, MediaMTX receives their video, and viewers watch it over HLS. We need to decide who may publish, how a stream becomes LIVE or ENDED, how viewers address a stream, and how reconnects are handled. ADR-0002 fixed the overall stack; this ADR records the concrete mechanisms.

## Decision

1. **One live path per creator: `live/<username>`.** Publishing (WHIP or RTMP) and viewing (HLS) use the same path. A creator broadcasts one stream at a time, so the path is stable and human-readable. The stream key never appears in a viewer-visible URL.
2. **Explicit "Go live".** `POST /streams/:id/go-live` moves a stream to `STARTING`. The media server refuses to accept a publisher unless the creator has a `STARTING` or `LIVE` stream. A stream becomes `LIVE` only when video is really arriving.
3. **HTTP auth callback.** MediaMTX runs with `authMethod: http` and calls `POST /internal/media/auth?secret=...` on the API for every publish attempt. The shared secret (`MEDIA_AUTH_SECRET`) is injected via `MTX_AUTHHTTPADDRESS` in docker-compose and compared in constant time.
4. **Two credentials.** OBS/RTMP uses the long-lived stream key (hash lookup; only the hash is stored). The browser Creator Studio uses a short-lived signed publish token returned by "go live" (`tokenPurpose: 'publish'`, bound to one stream), so the browser never holds the long-lived key.
5. **Viewing is not authenticated at the media server.** `read` and `playback` are excluded from HTTP auth. Calling the API for every HLS segment request would not scale. Consequence: `PRIVATE` visibility hides stream metadata but does not protect the video URL. Protecting private playback (signed URLs) is future work.
6. **State is reconciled by polling, not hooks.** The API polls the MediaMTX control API every 2 seconds (`media.sync.ts`) and reconciles the database: `STARTING→LIVE` when the path is ready; `LIVE` streams whose publisher has gone get `disconnectedAt` and are ended after a 15 s grace period; reconnecting inside the grace period clears the flag; a `STARTING` stream that never receives video returns to `OFFLINE` after 10 minutes. If MediaMTX is unreachable the sync does nothing, so an outage never ends streams.
7. **Ending is authoritative.** `POST /streams/:id/end` updates the database first (so publish auth rejects reconnects) and then kicks the publisher through the MediaMTX API.

## Alternatives Considered

### MediaMTX `runOnReady` / `runOnNotReady` hooks

Event-driven and immediate, but the official image has no shell/curl, hooks are lost if the API is down, and they do not self-heal. Polling is simpler and idempotent.

### Authenticate every read

Would enable private playback but puts the API on the hot path of every segment fetch.

### Stream key embedded in the path (Twitch style)

Familiar for OBS, but the viewer-facing path would then need to differ from the publish path, which MediaMTX does not support without extra routing.

## Consequences

### Positive

- Publishing is closed by default; browser and OBS share one authorisation path.
- Reconnects, API restarts and media server restarts are handled without manual cleanup.
- No per-segment load on the API.

### Negative

- State changes lag up to the sync interval (about 2 s).
- Private streams are not video-private yet.
- Sync runs inside the API process; with several API instances it would run redundantly (it is idempotent, but a leader election or dedicated worker would be cleaner at scale).

### Risks

- The 2 s poll lists all paths; at hundreds of concurrent streams this should move to a dedicated worker or to event hooks.
- `host.docker.internal` is used so the container can reach an API on the host; production topology must provide a reachable API URL.

## Affected Components

- `apps/api` (`modules/media`, `modules/streams`), `packages/auth`, `packages/database`
- `infrastructure/mediamtx/mediamtx.yml`, `docker-compose.yml`
- `apps/web` (watch page)

## Follow-up

- Browser Creator Studio publishing via WHIP (uses the publish token).
- FFmpeg multi-quality ladder worker.
- Signed playback URLs for private streams.
