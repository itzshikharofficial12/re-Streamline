<div align="center">

<img src="assets/streamline-banner.svg" alt="StreamLine — go live from your browser, everything else is handled" width="100%"/>

<br/>

<h3>Open-source live streaming platform</h3>

<p>Go live from the browser · adaptive HLS playback · real-time chat · replays · moderation · analytics</p>

[![CI](https://github.com/itzshikharofficial12/re-Streamline/actions/workflows/ci.yml/badge.svg)](https://github.com/itzshikharofficial12/re-Streamline/actions/workflows/ci.yml)
![Status](https://img.shields.io/badge/status-pre--launch-5fe0bf?labelColor=1d1d20)
![Node](https://img.shields.io/badge/node-24-5fe0bf?labelColor=1d1d20&logo=nodedotjs&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-9-5fe0bf?labelColor=1d1d20&logo=pnpm&logoColor=white)
![License](https://img.shields.io/badge/license-TBD-71717a?labelColor=1d1d20)

<p>
  <a href="#-quick-start"><b>Quick start</b></a> ·
  <a href="#-features"><b>Features</b></a> ·
  <a href="#-architecture"><b>Architecture</b></a> ·
  <a href="docs/README.md"><b>Docs</b></a> ·
  <a href="CONTRIBUTING.md"><b>Contributing</b></a>
</p>

</div>

<br/>

## ✨ Why StreamLine

Most "streaming" demos stop at a video player. StreamLine covers the **whole path a live broadcast
takes**: ingest, transcoding, delivery, chat, moderation, recording and analytics. It's built with
the reliability and service boundaries of a real platform, in a codebase small enough to read in
an afternoon.

<br/>

## 🎬 Features

<table>
  <tr>
    <td width="33%" valign="top">
      <h4>📡 Go live in the browser</h4>
      Camera and mic over <b>WebRTC (WHIP)</b>, with nothing to install. OBS and other RTMP encoders work too.
    </td>
    <td width="33%" valign="top">
      <h4>🎞️ Adaptive playback</h4>
      FFmpeg ladder (720p · 480p · 360p) as <b>HLS</b>, live rewind, signed live URLs, theatre mode.
    </td>
    <td width="33%" valign="top">
      <h4>⏺️ Replays</h4>
      Every broadcast is recorded, with <b>chat replay</b>, resume, likes, views and up next.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h4>💬 Real-time chat</h4>
      Slow mode, followers-only, <b>AutoMod</b> review queue, Shield Mode, mods and VIPs, timeouts and bans with reasons.
    </td>
    <td valign="top">
      <h4>📺 Channels &amp; discovery</h4>
      Banners, tabs, liked replays (opt-in), follow with go-live alerts, categories, search, following feed.
    </td>
    <td valign="top">
      <h4>🎛️ Creator Studio</h4>
      Control-room stream manager, scheduling, thumbnails, <b>analytics</b>, recordings, a full moderation suite.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <h4>🛡️ Admin console</h4>
      Report triage, suspensions and appeals, live oversight, staff roles, <b>audit log</b>, platform settings.
    </td>
    <td valign="top">
      <h4>👤 Accounts</h4>
      Email verification, sessions, notification preferences, privacy controls, data export, account deletion.
    </td>
    <td valign="top">
      <h4>📚 Help centre</h4>
      Built-in <code>/docs</code> with user guides, Terms, Privacy and Community Guidelines.
    </td>
  </tr>
</table>

<sub>Every page and feature is described in <a href="docs/product/FEATURES.md"><code>docs/product/FEATURES.md</code></a>.</sub>

<br/>

## 🚀 Quick start

> **You need:** Node.js 24 · pnpm 9 (`corepack enable`) · Docker with Compose v2.
> Details in [requirements](docs/getting-started/REQUIREMENTS.md).

**1 · Clone and install**

```bash
git clone https://github.com/itzshikharofficial12/re-Streamline.git && cd re-Streamline
cp .env.example .env
pnpm install && pnpm db:generate && pnpm build
```

**2 · Start the infrastructure and create the database**

```bash
docker compose up -d      # Postgres · Redis · MinIO · MediaMTX · transcoder · HLS origin · Mailpit
pnpm db:migrate
pnpm create-admin you@example.com yourname --super
```

**3 · Run it**

```bash
pnpm dev                  # web :3000 · API :4000 · realtime :4002
```

Open **http://localhost:3000**, log in and hit **Go live** 🎥

| Where                | URL                        |
| -------------------- | -------------------------- |
| App                  | http://localhost:3000      |
| API reference        | http://localhost:4000/docs |
| Emails (Mailpit)     | http://localhost:8025      |
| Stored files (MinIO) | http://localhost:9001      |

<sub>Step-by-step guide: <a href="docs/getting-started/INSTALLATION.md">installation</a> · Something wrong? <a href="docs/getting-started/TROUBLESHOOTING.md">troubleshooting</a></sub>

<br/>

## 🏗️ Architecture

**Live video**: from camera to viewers, and into replays

```mermaid
flowchart LR
  B["🎥 Browser<br/>Creator Studio"] -->|WebRTC / WHIP| M["MediaMTX<br/>ingest"]
  O["🖥️ OBS"] -->|RTMP| M
  M -->|RTSP| T["Transcoder<br/>FFmpeg ladder"]
  T -->|live HLS| H["HLS origin<br/>nginx"]
  T -->|replay| S3[("MinIO / S3")]
  S3 --> H
  H -->|720p · 480p · 360p| V["👀 Viewers"]
  classDef accent fill:#5fe0bf,stroke:#0f9f7f,color:#141416
  class M,T,H accent
```

**Application**: pages, API, chat and data

```mermaid
flowchart LR
  U["🧑 Browser"] <-->|pages| W["Web<br/>Next.js"]
  W <-->|REST| A["API<br/>Express"]
  U <-->|chat · WebSocket| R["Realtime<br/>Socket.IO"]
  A --> P[("PostgreSQL")]
  A <-->|pub/sub| RD[("Redis")]
  R <--> RD
  M["MediaMTX"] -.->|may publish?| A
  classDef accent fill:#5fe0bf,stroke:#0f9f7f,color:#141416
  class W,A,R accent
```

<details>
<summary><b>What each part does</b></summary>

<br/>

| Part                        | Role                                                                            |
| --------------------------- | ------------------------------------------------------------------------------- |
| `apps/web`                  | Next.js UI: viewer, Creator Studio, Admin console, settings, help centre        |
| `apps/api`                  | REST API: auth, streams, channels, moderation, admin. Authorises every publish. |
| `services/realtime`         | Socket.IO chat, presence and notifications                                      |
| `services/media/transcoder` | FFmpeg ladder, live HLS with rewind, thumbnails, recordings                     |
| MediaMTX                    | Ingest gateway for WebRTC/WHIP and RTMP                                         |
| nginx HLS origin            | Serves live and replay video and images, with signed live URLs                  |
| PostgreSQL · Redis · MinIO  | Data · cache and pub/sub · object storage                                       |

Deep dives: [services & ports](docs/architecture/SERVICES.md) ·
[system flows](docs/architecture/SYSTEM_FLOWS.md) · [streaming](docs/streaming/STREAMING.md) ·
[decisions (ADRs)](docs/decisions/)

</details>

<br/>

## 🧰 Tech stack

<p>
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white"/>
  <img alt="Next.js" src="https://img.shields.io/badge/Next.js_14-000000?style=flat-square&logo=nextdotjs&logoColor=white"/>
  <img alt="React" src="https://img.shields.io/badge/React-20232A?style=flat-square&logo=react&logoColor=61DAFB"/>
  <img alt="Node.js" src="https://img.shields.io/badge/Node.js-339933?style=flat-square&logo=nodedotjs&logoColor=white"/>
  <img alt="Express" src="https://img.shields.io/badge/Express-000000?style=flat-square&logo=express&logoColor=white"/>
  <img alt="Socket.IO" src="https://img.shields.io/badge/Socket.IO-010101?style=flat-square&logo=socketdotio&logoColor=white"/>
  <img alt="Prisma" src="https://img.shields.io/badge/Prisma-2D3748?style=flat-square&logo=prisma&logoColor=white"/>
  <img alt="PostgreSQL" src="https://img.shields.io/badge/PostgreSQL_16-4169E1?style=flat-square&logo=postgresql&logoColor=white"/>
  <img alt="Redis" src="https://img.shields.io/badge/Redis_7-DC382D?style=flat-square&logo=redis&logoColor=white"/>
  <img alt="FFmpeg" src="https://img.shields.io/badge/FFmpeg-007808?style=flat-square&logo=ffmpeg&logoColor=white"/>
  <img alt="WebRTC" src="https://img.shields.io/badge/WebRTC-333333?style=flat-square&logo=webrtc&logoColor=white"/>
  <img alt="nginx" src="https://img.shields.io/badge/nginx-009639?style=flat-square&logo=nginx&logoColor=white"/>
  <img alt="MinIO" src="https://img.shields.io/badge/MinIO-C72E49?style=flat-square&logo=minio&logoColor=white"/>
  <img alt="Docker" src="https://img.shields.io/badge/Docker-2496ED?style=flat-square&logo=docker&logoColor=white"/>
  <img alt="Caddy" src="https://img.shields.io/badge/Caddy-1F88C0?style=flat-square&logo=caddy&logoColor=white"/>
  <img alt="Turborepo" src="https://img.shields.io/badge/Turborepo-EF4444?style=flat-square&logo=turborepo&logoColor=white"/>
</p>

<details>
<summary><b>By area</b></summary>

<br/>

| Area     | Technology                                                                 |
| -------- | -------------------------------------------------------------------------- |
| Web      | Next.js 14, React, TanStack Query, Radix, Video.js 10 + hls.js, recharts   |
| Backend  | Node.js 24, Express, Zod, custom JWT cookie auth, Pino, OpenAPI            |
| Realtime | Socket.IO, Redis pub/sub                                                   |
| Data     | PostgreSQL 16 + Prisma, Redis 7, MinIO (or any S3-compatible store)        |
| Media    | MediaMTX (WebRTC/WHIP, RTMP), FFmpeg, HLS, nginx                           |
| Ops      | Docker Compose, Caddy (automatic HTTPS), GitHub Actions, Sentry (optional) |
| Repo     | pnpm workspaces + Turborepo                                                |

</details>

<br/>

## 📁 Repository

```text
apps/
├── web/                     Next.js app
└── api/                     Express API + operator CLIs (create-admin, reset-password)
services/
├── realtime/                Socket.IO chat and presence
└── media/transcoder/        FFmpeg ladder, live HLS, recordings
packages/
├── database/                Prisma schema, migrations, client
└── auth · types · validation · config
infrastructure/              MediaMTX, nginx, Caddy, production Dockerfile
docs/                        Documentation (start at docs/README.md)
docker-compose.yml           Local infrastructure
docker-compose.prod.yml      Production stack
```

<sub>Reserved, currently empty folders (<code>services/media/ingest</code>, <code>recorder</code>, <code>services/analytics</code>, <code>packages/ui</code>, <code>utils</code>) are explained in <a href="docs/architecture/SERVICES.md#placeholder-folders">SERVICES.md</a>.</sub>

<br/>

## 📖 Documentation

|     | Guide                                                      | For                                  |
| --- | ---------------------------------------------------------- | ------------------------------------ |
| 🧾  | [Requirements](docs/getting-started/REQUIREMENTS.md)       | What you need before installing      |
| ⚙️  | [Installation](docs/getting-started/INSTALLATION.md)       | Local setup, first admin, going live |
| 🩺  | [Troubleshooting](docs/getting-started/TROUBLESHOOTING.md) | Fixes for common problems            |
| 🛠️  | [Development guide](docs/development/DEVELOPMENT.md)       | Repo layout, migrations, tests       |
| 🧩  | [Services & ports](docs/architecture/SERVICES.md)          | What every container does            |
| 🚢  | [Deployment](docs/deployment/DEPLOYMENT.md)                | Running it in production             |
| 📝  | [Change log](docs/development/CHANGELOG.md)                | Every change, newest first           |

<sub>Full index: <a href="docs/README.md"><code>docs/README.md</code></a></sub>

<br/>

## 📊 Project status

**Pre-launch.** Everything above is implemented and covered by automated tests (API, realtime,
auth, transcoder, web) that run in CI on every pull request.

- **Measured on one laptop:** 6 concurrent streams, 300 HLS viewers, 200 chat users
  ([load testing](docs/development/LOAD_TESTING.md)).
- **Up next:** trust & safety workflows, 2FA, replay comments, clips and chapters, screen sharing
  ([full list](docs/product/FEATURES.md#not-built-yet)).

<br/>

## 🤝 Contributing

Contributions are welcome! Start with **[`CONTRIBUTING.md`](CONTRIBUTING.md)** for the workflow,
checks and pull-request rules. If you use an AI coding agent, it must follow
[`AGENTS.md`](AGENTS.md).

```text
feat: add stream scheduling      fix: handle publisher reconnect      docs: document the HLS pipeline
```

## 🔒 Security

Never commit secrets. Report vulnerabilities **privately** to the maintainers, not in a public issue.

## 📄 License

To be decided. Until a license is added, all rights are reserved by the authors.

<br/>

<div align="center">
  <sub>Built to understand streaming from the inside out.</sub>
</div>
