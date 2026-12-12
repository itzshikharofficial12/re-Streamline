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
