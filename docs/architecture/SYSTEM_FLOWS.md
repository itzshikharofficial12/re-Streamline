# System flows

How requests, events and media move through StreamLine as it is built today. The processes and
ports are described in [`SERVICES.md`](SERVICES.md); design reasons are in the ADRs.

## 1. Sign-up and sessions

```text
Browser ──POST /auth/signup──► api ──► postgres (user, hashed password)
                                 └──► SMTP (Mailpit locally): verification link
Browser ──GET /verify-email?token=…──► api (marks the email verified)
Browser ──POST /auth/login──► api
          ◄── cookies: access_token (JWT, 10 min, carries the session id `sid`)
                       refresh_token (opaque, 30 days, stored hashed in refresh_sessions)
Browser ──POST /auth/refresh──► api (rotates the refresh token; reuse of an old one revokes the session)
```

- State-changing requests must send `Origin` (the frontend URL) and `X-Requested-With` (CSRF defence).
- A suspended account gets 403 with the suspension details on login.
- Details: [`authentication.md`](authentication.md).

## 2. Going live

```text
1. Creator ──POST /streams──► api                        stream created (OFFLINE, or a scheduled time)
2. Creator ──POST /streams/:id/go-live──► api            status STARTING; returns a publish token and a
                                                            publish session (one owner per broadcast;
                                                            see docs/streaming/STREAMING.md)
3a. Browser ──WHIP (WebRTC) /live/<username>/whip──► mediamtx      token in the request
3b. OBS ────RTMP rtmp://host:1935/live/<username>?user=publisher&pass=<stream key>──► mediamtx
4. mediamtx ──POST /internal/media/auth──► api
      allowed only if the token or key belongs to <username> and they have a STARTING/LIVE stream
5. api media sync (every 2 s, MEDIA_SYNC_INTERVAL_MS) asks mediamtx which paths are receiving:
      STARTING + video arriving           → LIVE (followers notified)
      LIVE + publisher gone               → "reconnecting"; ENDED after STREAM_DISCONNECT_GRACE_MS (15 s)
      LIVE + publisher back within grace  → still LIVE
      STARTING + no video for 10 min      → OFFLINE
6. Creator ──POST /streams/:id/end──► api                 status ENDED
```

The sync is idempotent and is the single source of truth for live state, so a crashed browser or
encoder always resolves to a correct state.

## 3. Transcoding and live playback

```text
transcoder (polls mediamtx every 2 s for ready paths)
   │ RTSP rtsp://mediamtx:8554/live/<username>
   ▼
FFmpeg ABR ladder (renditions picked from the source height, up to 720p/480p/360p,
                   fixed output frame rate, 2 s segments)
   ├─► hls_data/<username>/  master.m3u8 + per-rendition playlists, LIVE_DVR_SECONDS of rewind
   └─► thumbnails (served under /img/thumbnails/…)

Viewer ──GET /streams/:id──► api   returns a signed URL: /hls/<expires>/<sig>/<username>/master.m3u8
Viewer player (Video.js + hls.js) ──► hls-origin (nginx secure_link checks the signature) ──► segments
```

- At most `LADDER_MAX_JOBS` streams get the ladder at once; any others are played as
  single-quality passthrough from MediaMTX's own HLS (`/live/<username>/…`).
- Signed URLs (ADR-0009) keep PRIVATE broadcasts from being watched by guessing the path, and
  MediaMTX refuses passthrough reads of PRIVATE streams.

## 4. Viewer counts

```text
Watch page ──POST /streams/:id/viewers/heartbeat every 10 s (one id per tab)──► api ──► redis presence
           ◄── response carries the current count (viewers seen within VIEWER_WINDOW_MS, 30 s)
api media sync ──► postgres: peak viewers + per-minute analytics buckets
```

## 5. Chat

```text
Browser ⇄ Socket.IO (cookie auth) ⇄ realtime
  send message ─► checks: ban/timeout, slow mode, followers-only, links, rules, Shield Mode, AutoMod
                   ├─ AutoMod hit → held for moderator review (never auto-banned)
                   └─ ok → broadcast to the stream room immediately
                           └─► buffer → postgres in one batch every 300 ms (CHAT_FLUSH_INTERVAL_MS)
Moderator actions (REST on api, or socket events) ─► postgres + redis pub/sub ─► realtime ─► room
```

- Moderation rules and reasons: [`docs/product/MODERATION.md`](../product/MODERATION.md),
  ADR-0006 and ADR-0012.

## 6. Recording and replays

```text
transcoder ──POST /internal/media/recordings/start──► api      recording row (RECORDING)
transcoder ──uploads segments + playlists──► minio recordings/<recordingId>/
stream ends
transcoder ──rewrites master.m3u8 with complete renditions only
           ──POST /internal/media/recordings/:id/complete──► api   READY (or FAILED), duration, size
api ──► the creator is notified ("Recording ready")
Viewer ──GET /vod/<id>──► web ──► hls-origin /vod/<id>/master.m3u8 ──► minio
```

- The creator can hide a replay (`published=false`) or delete it from Studio → Recordings.
- Chat replay, resume position (`watch_history`), likes and views are stored per replay.

## 7. Notifications

```text
Go-live, new follower, recording ready, moderation notices
   ──► api ──► postgres notifications
           ├─► redis pub/sub ──► realtime ──► `notification:new` to the user's room ──► toast + bell
           └─► email, if the user enabled it for that type (SMTP)
```

Users choose in-app/email per notification type in Settings → Notifications and can mute a
channel's go-live bell on its page.

## 8. Uploads (avatars, banners, thumbnails)

```text
Browser ──PUT /account/avatar | /account/banner | /streams/:id/thumbnail (raw image)──► api
api checks the type from magic bytes (PNG/JPEG/WebP) and size ──► minio avatars/ banners/ thumbnails/
Browser ◄── /img/<prefix>/<file> from hls-origin (only these public prefixes are readable)
```
