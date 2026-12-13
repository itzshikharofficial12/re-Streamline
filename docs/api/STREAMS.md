# Streams API

All responses use `{ success, data }` / `{ success: false, error: { code, message } }`.
State-changing requests need the same CSRF headers as the rest of the API
(`Origin` = frontend URL and `X-Requested-With`). "Auth" means the `access_token` cookie or a `Bearer` token.

| Method | Path                 | Auth     | Description                                                                                                                                               |
| ------ | -------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/categories`        | -        | List categories                                                                                                                                           |
| GET    | `/streams`           | -        | Public discovery list. Query: `status`, `category` (slug), `tag`, `q`, `page`, `limit` (max 50). Default shows only `LIVE` and `ENDED`                    |
| POST   | `/streams`           | required | Create a stream (`title`, `description?`, `categoryId?`, `tags?`, `visibility?`). Starts `OFFLINE`                                                        |
| GET    | `/streams/me`        | required | The caller's streams, every status and visibility                                                                                                         |
| GET    | `/streams/:id`       | optional | `PUBLIC`/`UNLISTED` visible to all, `PRIVATE` only to the owner (others get 404)                                                                          |
| PATCH  | `/streams/:id`       | owner    | Update fields (at least one)                                                                                                                              |
| DELETE | `/streams/:id`       | owner    | Delete. `409 STREAM_LIVE` while live                                                                                                                      |
| GET    | `/stream-key`        | required | Key metadata (`exists`, `prefix`, dates). Never the key itself                                                                                            |
| POST   | `/stream-key/rotate` | required | Create or replace the publishing key. The plaintext `key` is returned **once**; only a SHA-256 hash is stored. The previous key stops working immediately |

### Broadcasting

| Method | Path                   | Auth  | Description                                                                                                                                                                          |
| ------ | ---------------------- | ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| POST   | `/streams/:id/go-live` | owner | Arm the stream (`STARTING`). Returns `publish: { path, token, whipUrl, rtmpUrl }`. `409 ALREADY_LIVE` if another of your streams is broadcasting. Safe to repeat (re-issues a token) |
| POST   | `/streams/:id/end`     | owner | End the broadcast and disconnect the publisher. `409 NOT_LIVE` otherwise                                                                                                             |

Lifecycle: `OFFLINE/ENDED -> STARTING -> LIVE -> ENDED`. `STARTING -> LIVE` happens automatically when video reaches the media server; a LIVE stream that loses its publisher is ended after a 15 s grace period (reconnecting in time keeps it live). `status` is not writable via `PATCH`. See ADR-0003.

**Publishing**

- **OBS / RTMP:** server `rtmp://localhost:1935/live/<username>`, and set the password to the stream key: use the URL `rtmp://localhost:1935/live/<username>?user=publisher&pass=<stream-key>` (or put `<username>?user=publisher&pass=<key>` in OBS's stream key field).
- **Browser / WHIP:** `POST <whipUrl>` with `Authorization: Bearer <publish.token>`.
- A test feed: `scripts/media/test-publish.sh <username> <stream-key>`.

**Watching:** when `status` is `LIVE`, `playbackUrl` is an HLS manifest (hls.js, or native in Safari) and `qualities` lists what is available. When the transcoder's multi-quality ladder is ready, `playbackUrl` is `http://localhost:8080/hls/<username>/master.m3u8` and `qualities` is e.g. `["720p","480p","360p"]`; otherwise it is the single-quality MediaMTX passthrough and `qualities` is `["source"]` (see ADR-0004). The web app plays it at `/watch/<stream-id>`.

### Viewers, channels and follows (Phase 3, ADR-0005)

| Method | Path                             | Auth     | Description                                                                                                                                                     |
| ------ | -------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/streams/:id/viewers/heartbeat` | optional | Body `{ clientId: uuid }`. Send every ~10 s while watching a LIVE stream. Returns `{ viewerCount }` (null if counting is unavailable). `409 NOT_LIVE` otherwise |
| GET    | `/users/:username`               | optional | Channel profile: follower/following counts, `isFollowing`, `isSelf`, current `liveStream`                                                                       |
| PUT    | `/users/:username/follow`        | required | Follow (idempotent). `400 CANNOT_FOLLOW_SELF`                                                                                                                   |
| DELETE | `/users/:username/follow`        | required | Unfollow (idempotent)                                                                                                                                           |
| GET    | `/users/me/following`            | required | Followed channels, live ones first                                                                                                                              |

`GET /streams` also accepts `creator=<username>`, `following=true` (requires a session) and `sort=viewers|recent`. LIVE listings are sorted by viewers by default.

Stream responses include `viewerCount`, `peakViewers` (latest broadcast) and `reconnecting` (LIVE but the creator's connection dropped; the stream ends if they do not return within 15 s).

### Recordings, analytics and notifications (Phase 5, ADR-0007)

| Method | Path                          | Auth     | Description                                                                            |
| ------ | ----------------------------- | -------- | -------------------------------------------------------------------------------------- |
| GET    | `/recordings`                 | -        | Published READY replays of PUBLIC streams. Query: `creator`, `streamId`, `limit`       |
| GET    | `/recordings/me`              | required | Your recordings in every state (`RECORDING`, `READY`, `FAILED`)                        |
| GET    | `/recordings/:id`             | optional | One recording; `playbackUrl` = `http://localhost:8080/vod/<id>/master.m3u8` when READY |
| PATCH  | `/recordings/:id`             | owner    | `{ published: boolean }`                                                               |
| DELETE | `/recordings/:id`             | owner    | Deletes the recording and its files (`409` while recording)                            |
| GET    | `/analytics/overview`         | required | `range=7d                                                                              | 30d | all`: totals, per-day series, per-stream table |
| GET    | `/analytics/streams/:id`      | owner    | Minute-by-minute view of the stream's latest broadcast                                 |
| GET    | `/notifications`              | required | Latest 30 notifications and the unread count                                           |
| GET    | `/notifications/unread-count` | required |                                                                                        |
| POST   | `/notifications/read-all`     | required |                                                                                        |
| POST   | `/notifications/:id/read`     | required |                                                                                        |

Internal (transcoder → API, shared `MEDIA_AUTH_SECRET`): `POST /internal/media/recordings/start { username }`, `POST /internal/media/recordings/:id/complete { durationSeconds, sizeBytes, renditions }`.
