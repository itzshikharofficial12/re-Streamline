<div align="center">

<img src="assets/streamline-banner.svg" alt="StreamLine — Open-source live video streaming platform" width="100%"/>

<br/>

[![CI](https://github.com/itzshikharofficial12/re-Streamline/actions/workflows/ci.yml/badge.svg)](https://github.com/itzshikharofficial12/re-Streamline/actions/workflows/ci.yml)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)](#tech-stack)
[![Next.js](https://img.shields.io/badge/Next.js-000000?logo=next.js&logoColor=white)](#tech-stack)
[![License](https://img.shields.io/badge/license-TBD-lightgrey)](#license)

### Broadcast. Process. Deliver. Interact. Analyze.

**StreamLine is an open-source live streaming platform: go live from your browser, watch in
adaptive HLS, chat in real time, and keep every broadcast as a replay.**

[Quick start](#quick-start) · [Features](#features) · [Architecture](#architecture) ·
[Documentation](docs/README.md) · [Contributing](CONTRIBUTING.md)

</div>

---

## What is StreamLine?

StreamLine is a complete streaming platform, not just a video player. It covers the whole path a
live broadcast takes (ingest, transcoding, delivery, chat, moderation, recording and analytics)
with the reliability and boundaries of a real service, in a codebase small enough to understand.

## Features

- **Go live from the browser.** Camera and microphone over WebRTC (WHIP), with no software to
  install. OBS and other RTMP encoders also work.
- **Adaptive playback.** An FFmpeg ladder (720p/480p/360p) as HLS, live rewind (DVR), signed live
  URLs, theatre mode, quality menu.
- **Replays.** Every broadcast is recorded, with chat replay, resume, likes and views.
- **Real-time chat.** Slow mode, followers-only, AutoMod review queue, Shield Mode, moderators
  and VIPs, timeouts and bans with reasons, unban requests.
- **Channels.** Banner, bio, links, tabs for replays, upcoming streams, liked replays (opt-in) and
  about/stats. Follow with go-live notifications.
- **Discovery.** Home with live and recent streams, categories, search, following.
- **Creator Studio.** A control-room stream manager, scheduling, thumbnails, analytics (viewers,
  peaks, chat activity), recordings management, a full channel moderation suite.
- **Admin console.** Report triage, user management with suspensions and appeals, live stream
  oversight, staff roles, audit log, platform settings (sign-ups, maintenance, announcements).
- **Accounts.** Email verification, password reset, sessions, notification preferences, privacy
  controls, data export, account deletion.
- **Help centre.** `/docs` with user guides and legal pages.

The full page-by-page list is in [`docs/product/FEATURES.md`](docs/product/FEATURES.md).

## Quick start

You need **Node.js 24**, **pnpm 9** (`corepack enable`) and **Docker** with Compose v2. Full
details: [requirements](docs/getting-started/REQUIREMENTS.md).

```bash
git clone https://github.com/itzshikharofficial12/re-Streamline.git
cd re-Streamline
cp .env.example .env

pnpm install
pnpm db:generate
pnpm build                                                # build the shared packages once

docker compose up -d                                      # Postgres, Redis, MinIO, MediaMTX, transcoder, HLS origin, Mailpit
pnpm db:migrate
pnpm create-admin you@example.com yourname --super

pnpm dev                                                  # web :3000 · API :4000 · realtime :4002
```

Open http://localhost:3000, log in, and click **Go live**. Emails (verification, password reset)
arrive in Mailpit at http://localhost:8025. API reference: http://localhost:4000/docs.

Step-by-step guide with checks: [installation](docs/getting-started/INSTALLATION.md) · Problems:
[troubleshooting](docs/getting-started/TROUBLESHOOTING.md).

## Architecture

<img src="assets/architecture.svg" alt="StreamLine high-level architecture" width="100%"/>

```text
Creator Studio (browser) ──WebRTC/WHIP──┐
OBS / encoder ──────────────RTMP────────┴─► MediaMTX ──► transcoder (FFmpeg ABR ladder)
                                                │                 ├─► live HLS ──► nginx origin ──► viewers
                                   publish auth │                 └─► replays (MinIO/S3) ──► nginx origin
                                                ▼
Web (Next.js) ◄──REST──► API (Express) ◄──► PostgreSQL · Redis ◄──► Realtime (Socket.IO chat)
```

| Process / container         | Role                                                                           |
| --------------------------- | ------------------------------------------------------------------------------ |
| `apps/web`                  | Next.js UI: viewer, Creator Studio, Admin console, settings, help centre       |
| `apps/api`                  | REST API: auth, streams, channels, moderation, admin; authorises every publish |
| `services/realtime`         | Socket.IO chat, presence, notifications                                        |
| `services/media/transcoder` | FFmpeg ladder, live HLS with rewind, thumbnails, recordings                    |
| MediaMTX                    | Ingest gateway for WebRTC/WHIP and RTMP                                        |
| nginx HLS origin            | Serves live and replay video and images (signed live URLs)                     |
| PostgreSQL · Redis · MinIO  | Data, cache/pub-sub, object storage                                            |

More: [services, containers and ports](docs/architecture/SERVICES.md) ·
[system flows](docs/architecture/SYSTEM_FLOWS.md) · [streaming](docs/streaming/STREAMING.md) ·
[decisions (ADRs)](docs/decisions/).

## Tech stack

| Area     | Technology                                                                           |
| -------- | ------------------------------------------------------------------------------------ |
| Web      | Next.js 14, React, TypeScript, TanStack Query, Radix, Video.js 10 + hls.js, recharts |
| Backend  | Node.js 24, Express, Zod, custom JWT cookie auth, Pino, OpenAPI                      |
| Realtime | Socket.IO, Redis pub/sub                                                             |
| Data     | PostgreSQL 16 + Prisma, Redis 7, MinIO (any S3-compatible store)                     |
| Media    | MediaMTX (WebRTC/WHIP, RTMP), FFmpeg, HLS, nginx                                     |
| Ops      | Docker Compose, Caddy (automatic HTTPS), GitHub Actions, Sentry (optional)           |
| Repo     | pnpm workspaces + Turborepo                                                          |

## Repository structure

```text
apps/
  web/                    Next.js app
  api/                    Express API (+ operator CLIs: create-admin, reset-password)
services/
  realtime/               Socket.IO chat and presence
  media/transcoder/       FFmpeg ladder, live HLS, recordings
  media/ingest|recorder/, analytics/   reserved (see docs/architecture/SERVICES.md)
packages/
  database/               Prisma schema, migrations, client
  auth/ types/ validation/ config/     shared code and configuration
infrastructure/           MediaMTX, nginx, Caddy, production Dockerfile
scripts/media/            test-publish.sh (synthetic RTMP feed)
tests/load/               load-testing tools
docs/                     documentation (start at docs/README.md)
docker-compose.yml        local infrastructure
docker-compose.prod.yml   production stack
```

## Documentation

Everything is indexed in **[`docs/README.md`](docs/README.md)**. The most used:

| Document                                                   | For                                    |
| ---------------------------------------------------------- | -------------------------------------- |
| [Requirements](docs/getting-started/REQUIREMENTS.md)       | What you need before installing        |
| [Installation](docs/getting-started/INSTALLATION.md)       | Local setup, first admin, going live   |
| [Troubleshooting](docs/getting-started/TROUBLESHOOTING.md) | Fixes for common problems              |
| [Development guide](docs/development/DEVELOPMENT.md)       | Repo layout, migrations, tests, checks |
| [Services & ports](docs/architecture/SERVICES.md)          | What every container does              |
| [Deployment](docs/deployment/DEPLOYMENT.md)                | Running it in production               |
| [Change log](docs/development/CHANGELOG.md)                | Every change, newest first             |

## Project status

Pre-launch. The platform described above is implemented and covered by automated tests (API,
realtime, auth, transcoder, web) that run in CI. Measured on a single laptop: 6 concurrent streams,
300 HLS viewers and 200 chat users ([load testing](docs/development/LOAD_TESTING.md)). What's still
planned is listed at the end of [`FEATURES.md`](docs/product/FEATURES.md#not-built-yet).

## Contributing

Contributions are welcome. Read **[`CONTRIBUTING.md`](CONTRIBUTING.md)** for the workflow, checks
and pull-request rules, and [`AGENTS.md`](AGENTS.md) if you use an AI coding agent.

## Security

Never commit secrets. Report vulnerabilities privately to the maintainers, not in a public issue.

## License

To be decided. Until a license is added, all rights are reserved by the authors.
