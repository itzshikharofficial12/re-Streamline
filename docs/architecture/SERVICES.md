# Services, containers and ports

What every running process in StreamLine does, how they talk to each other and which ports they
use. For the reasoning behind the design see [`ARCHITECTURE.md`](ARCHITECTURE.md) and the ADRs in
[`docs/decisions/`](../decisions/).

In **local development** the three app processes (web, API, realtime) run on your machine via
`pnpm dev`, and Docker (`docker-compose.yml`) runs everything else. In **production**
(`docker-compose.prod.yml`) everything is a container behind one Caddy edge.

## The app (our code)

| Process      | Source              | What it does                                                                                                                                                                                  |
| ------------ | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **web**      | `apps/web`          | Next.js UI: home, watch, channels, replays, Creator Studio, Admin console, settings, `/docs`.                                                                                                 |
| **api**      | `apps/api`          | Express REST API with JWT cookie auth: accounts, streams, channels, follows, replays, moderation, admin. Also the media gatekeeper: MediaMTX asks it whether each publish or read is allowed. |
| **realtime** | `services/realtime` | Socket.IO: live chat, viewer counts, moderation events, go-live notifications.                                                                                                                |
| **migrate**  | `packages/database` | Production only. Runs `prisma migrate deploy` once, then exits; the API and realtime start after it succeeds.                                                                                 |

## Data

| Container    | What it holds                                                                                                                                                    |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **postgres** | Permanent data: users, streams, recordings, chat history, follows, reports, moderation, settings (Prisma schema in `packages/database/prisma/schema.prisma`).    |
| **redis**    | Fast, temporary data: rate limits, viewer presence, the chat write buffer, cached checks, and pub/sub events between the API, realtime and transcoder.           |
| **minio**    | S3-compatible object storage: replay segments (`recordings/`), thumbnails, avatars, banners. Swappable for AWS S3 or Cloudflare R2 through the `S3_*` variables. |

## Video pipeline

| Container      | What it does                                                                                                                                                                                                                                                    |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **mediamtx**   | Ingest gateway. Receives browser **WebRTC (WHIP)** and **RTMP** (OBS), checks each publish with the API (`/internal/media/auth`), and re-publishes the stream internally over RTSP.                                                                             |
| **transcoder** | Our FFmpeg worker (`services/media/transcoder`). Pulls each live stream from MediaMTX, encodes the **ABR ladder** (up to 720p/480p/360p) as HLS on the shared `hls_data` volume, keeps a live rewind window, uploads the replay to MinIO, and makes thumbnails. |
| **hls-origin** | nginx. Serves live HLS from `hls_data` (signed URLs, ADR-0009), and replays and images from MinIO, to viewers' players.                                                                                                                                         |

## Supporting services

| Container   | What it does                                                                                                        |
| ----------- | ------------------------------------------------------------------------------------------------------------------- |
| **edge**    | Production only. Caddy: the single public entry point, with automatic HTTPS, routing paths to the containers below. |
| **mailpit** | Development only. Catches outgoing email (verification, password reset) and shows it at http://localhost:8025.      |

## How the pieces connect

```text
GO LIVE
  Browser ──WebRTC/WHIP──┐
  OBS ─────RTMP :1935────┴─► mediamtx ──"may this key publish?"──► api ──► postgres
                                │ RTSP :8554 (internal)
                                ▼
                            transcoder (FFmpeg ABR ladder)
                                ├─► hls_data volume ──► hls-origin ──► viewers (live)
                                └─► minio (replay) ───► hls-origin ──► viewers (replays)

WATCH   browser ─► /hls/<expires>/<sig>/... ─► hls-origin (checks signature) ─► Video.js + hls.js
CHAT    browser ⇄ realtime (WebSocket) ⇄ redis ⇄ postgres
EVENTS  api / transcoder ─publish─► redis ─subscribe─► realtime ─► browsers (go-live, viewer counts)
```

## Ports

### Local development

| Port         | Process    | Notes                                    |
| ------------ | ---------- | ---------------------------------------- |
| 3000         | web        |                                          |
| 4000         | api        | `/docs` serves the OpenAPI UI            |
| 4002         | realtime   |                                          |
| 5434         | postgres   | container port 5432                      |
| 6379         | redis      |                                          |
| 9000 / 9001  | minio      | S3 API / web console                     |
| 1935         | mediamtx   | RTMP ingest (OBS)                        |
| 8889         | mediamtx   | WebRTC/WHIP signalling (browser Go live) |
| 8189 udp+tcp | mediamtx   | WebRTC media packets                     |
| 8888         | mediamtx   | Raw HLS (not used by viewers)            |
| 9997         | mediamtx   | Control API, bound to 127.0.0.1          |
| 8554         | mediamtx   | RTSP, Docker network only                |
| 8080         | hls-origin | Live/replay video and images             |
| 1025 / 8025  | mailpit    | SMTP / inbox UI                          |

### Production: public ports

| Port         | Container | Why                                 |
| ------------ | --------- | ----------------------------------- |
| 80 / 443     | edge      | All web traffic (HTTPS)             |
| 1935/tcp     | mediamtx  | RTMP, only if you allow OBS         |
| 8189 udp+tcp | mediamtx  | WebRTC media for browser publishing |

Postgres, Redis, MinIO, the API and the rest stay on the private Docker network.

### Production: edge routes (`infrastructure/caddy/Caddyfile`)

| Path                                        | Goes to                                       |
| ------------------------------------------- | --------------------------------------------- |
| `/api/*`                                    | api:4000 (`/internal/*` returns 404 publicly) |
| `/socket.io/*`                              | realtime:4002                                 |
| `/hls/*`, `/img/*`, `/vod/<id>/*.m3u8\|.ts` | hls-origin:80                                 |
| `/live/<name>/whip`                         | mediamtx:8889                                 |
| `/live/*`                                   | mediamtx:8888                                 |
| everything else                             | web:3000                                      |

## Volumes

| Volume          | Holds                                                                                                                         |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------- |
| `postgres_data` | Database                                                                                                                      |
| `redis_data`    | Redis snapshot                                                                                                                |
| `minio_data`    | Replays, thumbnails, avatars, banners                                                                                         |
| `hls_data`      | Live segments shared by the transcoder and hls-origin. Temporary, about 0.7 GB per live stream for a 20-minute rewind window. |
| `caddy_data`    | Production HTTPS certificates                                                                                                 |

## Placeholder folders

`services/media/ingest`, `services/media/recorder`, `services/analytics`, `packages/ui` and
`packages/utils` are reserved and currently empty. Ingest is handled by MediaMTX's
configuration (`infrastructure/mediamtx/mediamtx.yml`), recording by the transcoder, and
analytics by the API (`apps/api/src/modules/analytics`).
