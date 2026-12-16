# Requirements

What you need before installing StreamLine. If you only want to run it locally, read the
first two sections. Production servers are covered in
[`docs/deployment/DEPLOYMENT.md`](../deployment/DEPLOYMENT.md).

## Software

| Tool                        | Version                                                 | Why                                                                                                    |
| --------------------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| **Git**                     | any recent                                              | Clone the repository.                                                                                  |
| **Node.js**                 | **24** (CI uses 24; 20+ works)                          | Runs the web app, API and realtime service.                                                            |
| **pnpm**                    | **9** (pinned to `9.0.0` in `package.json`)             | Monorepo package manager. Run `corepack enable` once and the right version is picked up automatically. |
| **Docker** with Compose v2  | Docker Desktop (macOS/Windows) or Docker Engine (Linux) | Runs Postgres, Redis, MinIO, MediaMTX, the FFmpeg transcoder, the HLS origin and Mailpit.              |
| A modern browser            | Chrome, Edge, Firefox or Safari                         | Watching streams. Going live from the browser needs camera/microphone access (allowed on `localhost`). |
| **OBS Studio** _(optional)_ | 30+                                                     | Only if you want to test the RTMP ingest path. Browser publishing needs nothing extra.                 |

You do **not** need FFmpeg, Postgres or Redis installed on your machine; they all run in Docker.
On Windows, use WSL 2 with Docker Desktop's WSL integration.

## Hardware (local development)

| Resource | Minimum | Recommended | Notes                                                                                                                                            |
| -------- | ------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| CPU      | 4 cores | 8 cores     | Each live stream with the multi-quality ladder costs about 1–2 cores of FFmpeg.                                                                  |
| RAM      | 8 GB    | 16 GB       | Docker Desktop should get at least 4 GB.                                                                                                         |
| Disk     | 10 GB   | 20 GB+      | Docker images plus `node_modules` are about 5 GB. Live rewind keeps about 0.7 GB per live stream (`LIVE_DVR_SECONDS=1200`); replays go to MinIO. |

## Free ports (local development)

These ports must be free on your machine. All of them can be changed in `.env`.

| Port         | Used by                               | `.env` variable                        |
| ------------ | ------------------------------------- | -------------------------------------- |
| 3000         | Web app (Next.js)                     | fixed in `apps/web/package.json`       |
| 4000         | API (Express)                         | `API_PORT`                             |
| 4002         | Realtime (Socket.IO)                  | `REALTIME_PORT`                        |
| 5434         | PostgreSQL                            | `POSTGRES_PORT`                        |
| 6379         | Redis                                 | `REDIS_PORT`                           |
| 9000 / 9001  | MinIO S3 API / web console            | `MINIO_API_PORT`, `MINIO_CONSOLE_PORT` |
| 1935         | MediaMTX RTMP (OBS)                   | `MEDIAMTX_RTMP_PORT`                   |
| 8888         | MediaMTX HLS (internal use)           | `MEDIAMTX_HLS_PORT`                    |
| 8889         | MediaMTX WebRTC/WHIP                  | `MEDIAMTX_WEBRTC_PORT`                 |
| 8189 udp+tcp | MediaMTX WebRTC media                 | `MEDIAMTX_WEBRTC_UDP_PORT`             |
| 9997         | MediaMTX control API (localhost only) | `MEDIAMTX_API_PORT`                    |
| 8080         | HLS origin (nginx)                    | `HLS_ORIGIN_PORT`                      |
| 1025 / 8025  | Mailpit SMTP / inbox                  | `MAILPIT_SMTP_PORT`, `MAILPIT_UI_PORT` |

If you change `API_PORT`, also change `NEXT_PUBLIC_API_URL` to match. MediaMTX reads
`API_PORT` to reach the API's publish-auth callback.

Check a port with `lsof -i :3000` (macOS/Linux) or `netstat -ano | findstr :3000` (Windows).

## Accounts and keys

None. Local development uses the throwaway secrets in `.env.example`, a local MinIO instead of
S3, and Mailpit instead of a real mail provider. Never reuse those values in production.

## Next step

Install and run it: [`INSTALLATION.md`](INSTALLATION.md).
