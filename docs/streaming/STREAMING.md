# Streaming architecture

How live video gets from a creator to viewers, and how broadcasts become replays. Request-level
flows are in [`docs/architecture/SYSTEM_FLOWS.md`](../architecture/SYSTEM_FLOWS.md); containers
and ports in [`SERVICES.md`](../architecture/SERVICES.md). Decisions: ADR-0001 (browser
publishing), ADR-0003 (media auth and lifecycle), ADR-0004 (ABR ladder), ADR-0009 (signed playback).

## Principles

- **Browser first.** Creators go live from Creator Studio with their camera and microphone
  (`getUserMedia`, published over WebRTC/WHIP). OBS or any RTMP encoder is an optional second path.
- **The API decides.** MediaMTX accepts or refuses every publish (and every direct read) by asking
  the API. Nothing is published without an explicit "go live".
- **The media server is the source of truth for "is it live".** The API reconciles database state
  with what MediaMTX is actually receiving every 2 seconds.

## Pipeline

```text
Creator Studio (getUserMedia) ──WebRTC/WHIP──┐
OBS / encoder ──────────────RTMP :1935───────┴─► MediaMTX ──RTSP (internal)──► transcoder (FFmpeg)
                                                                                 │
                    live: hls_data volume ◄─────────────────────────────────────┤
                    replay: MinIO recordings/<id>/ ◄────────────────────────────┘
                                   │
                   hls-origin (nginx) ──HTTP──► Video.js + hls.js in the browser
```

## Ingest

| Path           | URL                                                                              | Credential                                                      |
| -------------- | -------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Browser (WHIP) | `<origin>/live/<username>/whip`                                                  | Short-lived publish token issued by `POST /streams/:id/go-live` |
| RTMP (OBS)     | `rtmp://<host>:1935/live` with key `<username>?user=publisher&pass=<stream key>` | Long-lived stream key (stored hashed; rotate in Studio)         |

Either way the publish is allowed only if the credential belongs to `<username>` and that user has
a stream in `STARTING` or `LIVE` state, and isn't suspended (`apps/api/src/modules/media/media.auth.ts`).

### One publisher per broadcast (publish sessions)

MediaMTX lets a new publisher replace the current one on a path (needed so a creator can
reconnect after a network blip). To stop two tabs, or a tab and OBS, from replacing each other
forever, each broadcast has an owner in `streams.publish_session`:

- **Browser:** `go-live` returns a `session`, and Studio keeps it in `sessionStorage`.
  Reconnects and page reloads send it back as `resume`, so the same tab can always continue.
- **Second tab:** without the session, while someone is publishing, it gets
  `409 PUBLISHING_ELSEWHERE`. Studio offers **Take over here**, which sends `takeover: true`.
- **Replaced tab:** its `resume` gets `409 SESSION_REPLACED`, and the media server refuses its
  old token. Studio also notices from the owner-only `publishSession` field on the stream, then
  stops publishing and shows "this one stopped" instead of reconnecting.
- **Encoder (stream key):** it cannot knock a live browser broadcast off. When it connects to
  an idle broadcast it becomes the owner (`publish_session = 'key'`).

### Audio-only broadcasts

The media sync reads each path's track list from MediaMTX. A live stream without a video track
gets `videoMissing: true`:

- Viewers see "The creator's video isn't coming through" instead of a black player.
- Studio warns the creator. In browser mode it republishes the camera automatically (at most
  twice); for an encoder it points at the OBS video source.

`webrtcTrackGatherTimeout` (20 s) is how long MediaMTX waits for every track before starting a
path with whatever arrived.

## Stream lifecycle

`StreamStatus` in `schema.prisma`: `OFFLINE → STARTING → LIVE → ENDED`.

| Transition                 | Trigger                                                                                  |
| -------------------------- | ---------------------------------------------------------------------------------------- |
| OFFLINE → STARTING         | Creator clicks Go live (`POST /streams/:id/go-live`)                                     |
| STARTING → LIVE            | Media sync sees video arriving on `live/<username>`; followers are notified              |
| LIVE → LIVE "reconnecting" | Publisher disappears; `disconnectedAt` is set and viewers see a reconnecting notice      |
| reconnecting → LIVE        | Publisher returns within `STREAM_DISCONNECT_GRACE_MS` (15 s)                             |
| LIVE → ENDED               | Grace period expires, the creator ends the stream, or an admin ends it (reason required) |
| STARTING → OFFLINE         | No video arrives within 10 minutes                                                       |

The sync (`apps/api/src/modules/media/media.sync.ts`) is idempotent, so crashes and restarts of
any component converge on the correct state.

## Adaptive bitrate ladder

The transcoder (`services/media/transcoder`) watches MediaMTX for ready paths and starts one FFmpeg
process per live stream.

| Rung | Height | Video bitrate |
| ---- | ------ | ------------- |
| 720p | 720    | 2800 kbps     |
| 480p | 480    | 1400 kbps     |
| 360p | 360    | 600 kbps      |

- Audio: AAC 128 kbps, 48 kHz stereo on every rung.
- Never upscales. Rungs taller than the source are dropped; a source below 360p gets one rung at
  its own height.
- Output frame rate is pinned to the probed source rate (capped at 60, or 30 if unknown), so a
  bogus input rate after a reconnect can't stall the encoder.
- 2-second HLS segments. The live playlist keeps `LIVE_DVR_SECONDS` (default 1200 = 20 minutes) for
  rewind.
- At most `LADDER_MAX_JOBS` streams get the ladder at once. Others are played as single-quality
  passthrough straight from MediaMTX's HLS (`/live/<username>/…`).
- Live thumbnails are captured periodically and served from `/img/thumbnails/…`.

## Playback

- The API returns a **signed** live URL: `/hls/<expires>/<signature>/<username>/master.m3u8`.
  nginx's `secure_link` checks it with `HLS_SIGNING_SECRET`, so PRIVATE broadcasts can't be
  watched by guessing the path. MediaMTX also refuses passthrough reads of PRIVATE streams.
- The player is Video.js 10 with hls.js. It adapts quality automatically and offers a manual
  quality menu, live rewind (DVR) with a "LIVE" button that jumps back to the edge, and theatre mode.
- Live playlists are served gzipped; segments are cacheable.

## Recording and replays

- When a stream goes live the transcoder registers a recording (`RECORDING`) and uploads segments
  and playlists to `recordings/<recordingId>/` in MinIO as they're produced.
- On finish, the replay master is rewritten to list only renditions that cover the whole broadcast,
  and the recording becomes `READY` (or `FAILED` if nothing usable was produced).
- Replays play from `/vod/<id>/master.m3u8` through the HLS origin. Creators can hide or delete
  them in Studio → Recordings.
- Disable recording with `RECORDING_ENABLED=false`.

## Reliability

Handled today:

- creator disconnect and reconnect (15 s grace, reconnecting notice for viewers)
- FFmpeg restarts after a reconnect; replays keep the footage from every run
- a stream that never receives video (returns to OFFLINE)
- stale state after crashes (periodic reconciliation)

Known limitations:

- each reconnect restarts FFmpeg, leaving a gap of about 15–20 s
- the rung set follows the current source height, so a replay whose source switched resolution
  may lose its top rung
