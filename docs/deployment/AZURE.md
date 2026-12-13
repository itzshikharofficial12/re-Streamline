# StreamLine on Azure — Tech Stack & Server Requirements

A single page covering what StreamLine is built with and what it needs on Azure.
The setup follows `docker-compose.prod.yml` (see [DEPLOYMENT.md](DEPLOYMENT.md)).

---

## 1. Tech stack

| Layer                          | Technology                                                                                 |
| ------------------------------ | ------------------------------------------------------------------------------------------ |
| Frontend                       | Next.js 14 (React, TypeScript)                                                             |
| API                            | Node.js 24, Express, REST + Zod validation, Prisma ORM, custom JWT auth (httpOnly cookies) |
| Realtime (chat, notifications) | Node.js, Socket.IO with Redis adapter                                                      |
| Database                       | PostgreSQL 16                                                                              |
| Cache / live state             | Redis 7 (viewer counts, rate limits, chat state, pub/sub)                                  |
| Ingest (going live)            | MediaMTX: WebRTC/WHIP from the browser (primary), RTMP from OBS (optional)                 |
| Transcoding                    | FFmpeg worker: 720p / 480p / 360p adaptive HLS ladder, thumbnails, recordings              |
| Video delivery                 | nginx HLS origin with signed, expiring links (`secure_link`)                               |
| Object storage                 | MinIO (S3-compatible): recordings (VOD), avatars, thumbnails                               |
| Edge / HTTPS                   | Caddy: single public origin, automatic TLS (Let's Encrypt)                                 |
| Email                          | SMTP via nodemailer (password reset, email verification)                                   |
| Observability                  | Pino structured logs, request IDs, optional Sentry                                         |
| Packaging                      | Docker + Docker Compose (monorepo: pnpm workspaces + Turborepo)                            |
| CI                             | GitHub Actions (build, typecheck, lint, format, tests)                                     |

**Containers on the server:** `edge` (Caddy), `web`, `api`, `realtime`, `postgres`, `redis`,
`minio`, `mediamtx`, `transcoder`, `hls-origin` (nginx).

---

## 2. Azure requirements

### Virtual machine

| Item    | Requirement                                                                                            |
| ------- | ------------------------------------------------------------------------------------------------------ |
| Service | Azure Virtual Machine (one VM runs the whole stack)                                                    |
| Size    | **F4s v2** (4 vCPU, 8 GB RAM), or **D4as v5** (4 vCPU, 16 GB) for more headroom                        |
| Avoid   | **B-series (burstable)**: transcoding uses the CPU continuously                                        |
| OS      | Ubuntu Server 24.04 LTS (or 22.04), x64                                                                |
| Disk    | Premium SSD managed disk, **128 GB minimum, 256 GB recommended** (recordings ≈ 2.4 GB per stream-hour) |
| Region  | Closest to your users (e.g. Central India / South India)                                               |
| Access  | SSH key authentication                                                                                 |

### Networking

| Item      | Requirement                                                         |
| --------- | ------------------------------------------------------------------- |
| Public IP | **Static Standard IPv4** (required for WebRTC)                      |
| Domain    | DNS **A record** → static IP (Azure DNS, any registrar, or DuckDNS) |
| Firewall  | Network Security Group with the inbound rules below                 |

| Port     | Protocol      | Purpose                           | Required |
| -------- | ------------- | --------------------------------- | -------- |
| 22       | TCP           | SSH (restrict to your IP)         | Yes      |
| 80       | TCP           | HTTP / HTTPS certificate issuance | Yes      |
| 443      | TCP           | Website, API, video, chat         | Yes      |
| **8189** | **UDP + TCP** | Browser go-live (WebRTC media)    | **Yes**  |
| 1935     | TCP           | OBS / RTMP publishing             | Optional |

### Software on the VM

- Docker Engine + Docker Compose v2
- Git
- At least 8 GB free disk for the first image build

Everything else (PostgreSQL, Redis, MinIO, MediaMTX, FFmpeg, nginx, Caddy) runs in Docker.

### Supporting Azure services

| Need                | Azure service                                                      | Required    |
| ------------------- | ------------------------------------------------------------------ | ----------- |
| Transactional email | Azure Communication Services Email (SMTP), or an external provider | Yes         |
| Backups             | Azure Backup (VM snapshots) + nightly `pg_dump`                    | Recommended |
| Alerts              | Azure Monitor (CPU > 85%, disk > 80%)                              | Optional    |
| Error tracking      | Sentry (`SENTRY_DSN`)                                              | Optional    |

### Required configuration (`.env.production`)

`PUBLIC_URL`, `PUBLIC_HOST`, `POSTGRES_PASSWORD`, `JWT_SECRET` (32+ chars),
`MEDIA_AUTH_SECRET`, `HLS_SIGNING_SECRET`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`, `SMTP_URL`,
`MAIL_FROM`. Optional: `SENTRY_DSN`, `LOG_LEVEL`, `LADDER_MAX_JOBS`, `RECORDING_ENABLED`.

---

## 3. Azure constraints to know

- **WebRTC needs UDP 8189.** Azure Container Apps and App Service do not support UDP, so the
  media services must run on a VM (or AKS).
- **Azure Blob Storage is not S3-compatible.** StreamLine uses the S3 API, so MinIO runs on
  the VM with its data on the managed disk.
- **The transcoder and nginx share a local folder** for live HLS output, so they must run on
  the same machine.

### Scaling later (optional managed services)

| Component                                  | Azure service                                        |
| ------------------------------------------ | ---------------------------------------------------- |
| PostgreSQL                                 | Azure Database for PostgreSQL – Flexible Server      |
| Redis                                      | Azure Cache for Redis / Azure Managed Redis          |
| Web, API, realtime                         | Azure Container Apps (or keep the web app on Vercel) |
| Video delivery to viewers                  | Azure Front Door / CDN in front of `/hls` and `/vod` |
| Container images                           | Azure Container Registry                             |
| Secrets                                    | Azure Key Vault                                      |
| Media (MediaMTX, transcoder, nginx, MinIO) | Remains on VM(s)                                     |

---

## 4. Capacity of the recommended VM (4 vCPU)

| Metric                                    | Estimate                           |
| ----------------------------------------- | ---------------------------------- |
| Multi-quality live streams (720/480/360)  | 3 at once (≈ 1 CPU core each)      |
| Total live streams (incl. single quality) | about 20–30                        |
| Concurrent viewers (all streams)          | about 400–500 (limited by network) |
| Concurrent chat users                     | a few thousand                     |

Estimates come from the local load test (`docs/development/LOAD_TESTING.md`); re-run
`tests/load` on the VM to confirm.
