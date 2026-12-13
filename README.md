<div align="center">

<img src="assets/streamline-banner.svg" alt="StreamLine — Open-source live video streaming infrastructure" width="100%"/>

<br/>

[![Status](https://img.shields.io/badge/status-Phases%201--6%20complete-6ee7ff?style=for-the-badge)](#project-status)
[![TypeScript](https://img.shields.io/badge/TypeScript-Ready-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](#technology)
[![Next.js](https://img.shields.io/badge/Next.js-Ready-000000?style=for-the-badge&logo=next.js&logoColor=white)](#technology)
[![License](https://img.shields.io/badge/license-TBD-lightgrey?style=for-the-badge)](#license)

### Broadcast. Process. Deliver. Interact. Analyze.

**StreamLine is an open-source live video streaming infrastructure platform designed to demonstrate how modern streaming systems receive, process, distribute, and manage live experiences at scale.**

[Getting Started](#-getting-started) ·
[Architecture](#-architecture) ·
[Development](#-development) ·
[Contributing](CONTRIBUTING.md) ·
[Documentation](#-documentation)

</div>

---

## What is StreamLine?

StreamLine aims to provide a complete live streaming experience — not just a video player.

Creators should be able to broadcast live content while the platform handles the complexity of:

- Stream ingestion
- Live video processing
- Adaptive HLS playback
- Viewer experiences
- Real-time chat
- Community moderation
- Stream discovery
- Recording & VOD
- Creator analytics
- Notifications

The project is designed around the engineering challenges behind real streaming platforms: **reliability, performance, scalability, real-time communication, observability, and maintainability.**

---

## Project Goals

StreamLine is being built to demonstrate a production-quality streaming architecture that can evolve toward the scale described in the project requirements.

| Area                      | Target direction             |
| ------------------------- | ---------------------------- |
| Registered users          | 100,000+                     |
| Creators                  | 10,000+                      |
| Simultaneous live streams | 500+                         |
| Concurrent viewers        | 50,000+                      |
| Viewers per stream        | 10,000+                      |
| Chat                      | Millions of messages         |
| Video processing          | Thousands of segments/minute |
| Analytics                 | Millions of viewing events   |
| Delivery                  | Real-time                    |

> These are **engineering targets from the project PRD**, not claims about the current system's capacity.

---

## Architecture

### High-level view

<img src="assets/architecture.svg" alt="StreamLine high-level architecture" width="100%"/>

### Core streaming path

Broadcasting in StreamLine is browser-based via our own Creator Studio. **OBS is not required** to broadcast (external software like OBS publishing via RTMP is supported only as an optional secondary ingest path).

```text
Browser Creator Studio
(getUserMedia: camera/mic; planned getDisplayMedia: screen)
      │
      ├── WebRTC Signaling (SDP/ICE via API/MediaMTX) [Session negotiation only]
      │
      ▼ WebRTC Media Publishing (SRTP)
  MediaMTX (Ingest & Routing Gateway)
      │
      ▼ Internal Media Route
   FFmpeg (Transcoding when required)
      │
      ├── High quality
      ├── Medium quality
      └── Low quality
      │
      ▼
 HLS / Object Storage (MinIO / S3)
      │
      ▼ HTTP Delivery
 Browser Viewer (hls.js + HTML5 <video>)
```

> **Signaling Note:** WebRTC signaling negotiates the connection parameters (SDP offer/answer and ICE candidate exchange) between the Creator Studio and the ingestion server. Signaling is control plane communication, not the video stream itself. Audio and video flow over dedicated SRTP media channels once negotiated.

### Application path

```text
                    ┌──────────────────┐
                    │    Next.js Web   │
                    │ Viewer + Creator │
                    └────────┬─────────┘
                             │
                             ▼
                    ┌──────────────────┐
                    │       API        │
                    │ Core application │
                    └───────┬──────────┘
                            │
                ┌───────────┼───────────┐
                ▼           ▼           ▼
           PostgreSQL     Redis      Services
             + Prisma                  │
                                      ├─ Media
                                      ├─ Realtime
                                      └─ Analytics
```

---

## Main Components

| Component                   | Responsibility                                                                                                    |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `apps/web`                  | Next.js web application, browser Creator Studio (`getUserMedia`), viewer experience (`hls.js`), creator dashboard |
| `apps/api`                  | Core API, signaling negotiation, and application/domain logic                                                     |
| `services/media/ingest`     | WebRTC stream ingestion and MediaMTX routing (optional RTMP)                                                      |
| `services/media/transcoder` | FFmpeg processing and multi-quality HLS transcoding when required                                                 |
| `services/media/recorder`   | Recording and VOD processing                                                                                      |
| `services/realtime`         | Socket.io, WebSockets, chat and presence                                                                          |
| `services/analytics`        | Viewing and engagement analytics                                                                                  |
| `packages/database`         | Prisma schema/client and database access                                                                          |
| `packages/auth`             | Authentication and authorization                                                                                  |
| `packages/types`            | Shared TypeScript contracts                                                                                       |
| `packages/validation`       | Shared request/data validation                                                                                    |
| `packages/ui`               | Shared frontend UI components                                                                                     |
| `infrastructure`            | PostgreSQL, Redis, MinIO, MediaMTX, FFmpeg and deployment infrastructure                                          |

---

## ️ Technology

The initial architecture is built around:

### Web & Application

- **Next.js**
- **React**
- **TypeScript**
- **Node.js**
- **Browser Media APIs (`getUserMedia()`, planned `getDisplayMedia()`)**

### Data

- **PostgreSQL**
- **Prisma**
- **Redis**

### Media

- **WebRTC (WHIP / WHEP)**
- **MediaMTX**
- **FFmpeg**
- **HLS**
- **hls.js (HTML5 Video)**
- **MinIO / S3-compatible storage**

### Realtime

- **Socket.io**
- **WebSockets**
- **Redis Pub/Sub**

### Repository

- **pnpm**
- **Turborepo-style monorepo**

> Technology choices may evolve as implementation progresses. Significant architectural changes should be recorded through an ADR in `docs/decisions/`.

---

## Repository Structure

```text
streamline/
│
├── apps/
│   ├── web/                    # Next.js application
│   └── api/                    # Core API
│
├── services/
│   ├── media/
│   │   ├── ingest/             # WebRTC / MediaMTX (optional RTMP)
│   │   ├── transcoder/         # FFmpeg / HLS
│   │   └── recorder/           # Recording / VOD
│   ├── realtime/               # Socket.io / chat / presence
│   └── analytics/              # Analytics processing
│
├── packages/
│   ├── database/               # Prisma / PostgreSQL
│   ├── auth/                   # Authentication / authorization
│   ├── config/                 # Shared configuration
│   ├── types/                  # Shared contracts
│   ├── validation/             # Validation schemas
│   ├── ui/                     # Shared UI
│   └── utils/                  # Domain-agnostic utilities
│
├── infrastructure/             # Runtime infrastructure
├── scripts/                    # Development/test/media/database scripts
├── tests/                      # Integration/E2E/load tests
├── docs/                       # Technical documentation
├── .github/                    # GitHub workflows/templates
│
├── AGENTS.md                   # AI agent instructions
├── CONTRIBUTING.md             # Contribution guidelines
├── README.md                   # Project overview
├── .env.example                # Environment variable template
├── package.json
├── pnpm-workspace.yaml
└── turbo.json
```

---

## Project Status

All six planned phases are implemented (see `docs/development/ROADMAP.md` and `docs/development/CHANGELOG.md`):

| Phase                   | Delivered                                                                                             |
| ----------------------- | ----------------------------------------------------------------------------------------------------- |
| 1 Foundations           | Monorepo, auth, data model, Docker infrastructure, HLS proof of concept                               |
| 2 Live pipeline         | Browser (WHIP) and OBS (RTMP) ingest, publish authorisation, live lifecycle, multi-quality HLS ladder |
| 3 Viewer experience     | Viewer counts, follows, channel pages, trending discovery, reconnect handling                         |
| 4 Chat & moderation     | Socket.IO chat service, moderators, timeouts/bans, slow mode, followers-only, link blocking           |
| 5 Recordings & insights | Recordings/VOD with the same ladder, creator analytics, live notifications                            |
| 6 Delivery              | CI, OpenAPI docs, production Docker images + Caddy edge, load testing                                 |

Measured on a single laptop: 6 concurrent streams, 300 HLS viewers and 200 chat users (`docs/development/LOAD_TESTING.md`). The PRD scale targets remain design goals.

---

## Getting Started

### Prerequisites

- Node.js 20+ (24 recommended) and pnpm 9 (`corepack enable`)
- Docker with Compose v2
- A browser with camera access (or OBS) to go live

### Run locally

```bash
git clone https://github.com/itzshikharofficial12/re-Streamline.git
cd re-Streamline
cp .env.example .env
pnpm install
docker compose up -d                                   # Postgres, Redis, MinIO, MediaMTX, transcoder, HLS origin
pnpm --filter @streamline/database exec prisma migrate deploy
pnpm dev                                               # web :3000, API :4000, realtime :4002
```

Open http://localhost:3000, sign up, then **Go live** from the Studio. API docs: http://localhost:4000/docs.

More: `docs/development/DEVELOPMENT.md` (development), `docs/deployment/DEPLOYMENT.md` (production).

---

## Team Ownership

StreamLine is initially being developed by a four-developer team.

| Area                                        | Primary ownership |
| ------------------------------------------- | ----------------- |
| Core platform / backend / database          | Developer 1       |
| Frontend / UI / viewer experience           | Developer 2       |
| Media infrastructure / FFmpeg / MediaMTX    | Developer 3       |
| Realtime / Redis / analytics / load testing | Developer 4       |

Ownership indicates the primary maintainer of an area; it does **not** prevent other contributors from making necessary changes.

The detailed task breakdown and phase plan will live in the project documentation.

---

## Documentation

The repository treats documentation as part of the engineering deliverable.

| Document                                                                 | Purpose                                     |
| ------------------------------------------------------------------------ | ------------------------------------------- |
| [`AGENTS.md`](AGENTS.md)                                                 | Instructions and rules for AI coding agents |
| [`CONTRIBUTING.md`](CONTRIBUTING.md)                                     | Human contributor workflow                  |
| [`docs/architecture/ARCHITECTURE.md`](docs/architecture/ARCHITECTURE.md) | System architecture and boundaries          |
| [`docs/architecture/SYSTEM_FLOWS.md`](docs/architecture/SYSTEM_FLOWS.md) | System and data flows                       |
| [`docs/development/DEVELOPMENT.md`](docs/development/DEVELOPMENT.md)     | Development practices                       |
| [`docs/development/GIT_WORKFLOW.md`](docs/development/GIT_WORKFLOW.md)   | Branches, commits and PRs                   |
| [`docs/development/CHANGELOG.md`](docs/development/CHANGELOG.md)         | Permanent development change log            |
| [`docs/api/API_GUIDELINES.md`](docs/api/API_GUIDELINES.md)               | API conventions                             |
| [`docs/database/DATABASE.md`](docs/database/DATABASE.md)                 | Database guidelines                         |
| [`docs/streaming/STREAMING.md`](docs/streaming/STREAMING.md)             | Media and streaming architecture            |
| [`docs/realtime/REALTIME.md`](docs/realtime/REALTIME.md)                 | WebSocket/chat/realtime architecture        |
| [`docs/decisions/ADR_TEMPLATE.md`](docs/decisions/ADR_TEMPLATE.md)       | Architecture Decision Record template       |

---

## Contributing

We want StreamLine to remain easy to understand and contribute to.

Before contributing:

1. Read [`CONTRIBUTING.md`](CONTRIBUTING.md).
2. Read [`AGENTS.md`](AGENTS.md) if using an AI coding agent.
3. Check the relevant documentation.
4. Create a focused branch.
5. Make a focused change.
6. Add/update tests.
7. Update documentation when necessary.
8. Open a reviewable pull request.

### Commit style

```text
feat: add stream creation
fix: handle stream reconnect
refactor: simplify viewer presence
test: add chat fan-out tests
docs: document HLS pipeline
chore: update development tooling
```

---

## Security

Security is a core engineering requirement.

Never commit:

- passwords
- API keys
- access tokens
- private credentials
- production secrets

Server-side authorization must not trust client-provided:

- roles
- ownership
- moderator permissions
- stream status

Security issues should be reported privately to the project maintainers rather than disclosed publicly in an issue.

---

## Testing Philosophy

StreamLine will eventually require testing at multiple levels:

```text
Unit
  ↓
Integration
  ↓
End-to-End
  ↓
Load / Performance
```

Particular attention will be given to failure scenarios in:

- live stream ingestion
- creator disconnect/reconnect
- FFmpeg processing
- HLS availability
- WebSocket connections
- chat fan-out
- viewer presence
- analytics ingestion

A feature is not considered production-ready merely because it compiles.

---

## Engineering Principles

StreamLine follows a few simple principles:

### 1. Correctness before complexity

Build the correct system before optimizing it.

### 2. Clear ownership

Every feature should have an obvious home.

### 3. Shared contracts

Frontend, backend, and services should communicate through explicit contracts.

### 4. Failure is normal

Networks disconnect. Processes crash. Streams stop. Users reconnect.

Design for it.

### 5. Scale consciously

The project has ambitious scale targets, but we should not introduce unnecessary distributed-system complexity before it is justified.

### 6. Documentation is code

If an architectural decision is important enough to affect other developers, document it.

### 7. Small, reviewable changes

Prefer focused PRs over massive changes that are difficult to review.

---

## Roadmap

### Phase 0 — Initialization

- [x] Repository structure
- [x] Documentation foundation
- [x] Agent instructions
- [ ] Final architecture decisions
- [ ] Team ownership/task plan
- [ ] Development environment

### Phase 1 — Foundations & HLS POC

- [ ] Next.js scaffolding
- [ ] Prisma scaffolding
- [ ] Authentication
- [ ] `User` / `Stream` / `Follow` schema
- [ ] PostgreSQL
- [ ] Redis
- [ ] MinIO
- [ ] Docker Compose
- [ ] Standalone FFmpeg HLS proof
- [ ] Multi-quality playback with hls.js

### Phase 2 — Live Ingest

- [ ] MediaMTX WebRTC & routing setup
- [ ] Browser Creator Studio camera & mic capture (`getUserMedia()`)
- [ ] WebRTC publishing & signaling integration
- [ ] FFmpeg worker pipeline for ABR HLS output
- [ ] MinIO integration
- [ ] Stream key & token generation
- [ ] Stream page playback (`hls.js`)
- [ ] End-to-end browser Creator Studio → viewer flow
- [ ] Optional external RTMP publishing (e.g., OBS)

### Phase 3 — Viewer & Creator

- [ ] Live stream discovery
- [ ] Viewer counting
- [ ] Creator dashboard
- [ ] Stream lifecycle handling
- [ ] Disconnect/reconnect handling

### Phase 4 — Realtime

- [ ] Socket.io server
- [ ] Redis Pub/Sub
- [ ] Chat
- [ ] Chat persistence
- [ ] Moderation
- [ ] Timeout
- [ ] Moderator roles

### Phase 5 — VOD, Analytics & Notifications

- [ ] Recording
- [ ] VOD manifests
- [ ] Viewer analytics
- [ ] Peak viewers
- [ ] Chat activity analytics
- [ ] Follow → go-live notifications

### Phase 6 — Hardening & Deployment

- [ ] Concurrent viewer testing
- [ ] Stream simulation
- [ ] Load testing
- [ ] Production deployment
- [ ] Architecture documentation
- [ ] API documentation
- [ ] Deployment documentation
- [ ] Contribution hardening
- [ ] Production fixes

---

## What Success Looks Like

StreamLine succeeds when:

- creators can reliably broadcast content
- viewers can watch streams smoothly
- communities can interact in real time
- stream history remains accessible
- creators understand their audience
- the architecture is production-quality
- the codebase is easy to contribute to
- the system can be tested under realistic load

---

## License

License: **TBD**

---

<div align="center">

### Built to understand streaming from the inside out.

**StreamLine · Open Source · Live Video Infrastructure**

</div>
