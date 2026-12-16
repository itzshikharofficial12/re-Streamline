# StreamLine documentation

Everything about running, understanding and contributing to StreamLine. Start with the section
that matches what you want to do.

> The in-app help centre at `/docs` (guides for viewers and creators, Terms, Privacy, Community
> Guidelines) is user-facing content that lives in the web app, not here.

## 1. Getting started: run it locally

| Document                                              | Read it when                                                       |
| ----------------------------------------------------- | ------------------------------------------------------------------ |
| [Requirements](getting-started/REQUIREMENTS.md)       | Before installing: software, hardware and free ports needed.       |
| [Installation](getting-started/INSTALLATION.md)       | Step-by-step local setup, first admin, going live, daily commands. |
| [Troubleshooting](getting-started/TROUBLESHOOTING.md) | Something doesn't start, connect or play.                          |

## 2. Contributing

| Document                                        | Read it when                                                    |
| ----------------------------------------------- | --------------------------------------------------------------- |
| [CONTRIBUTING.md](../CONTRIBUTING.md)           | Before your first pull request: workflow, checks, PR rules.     |
| [Development guide](development/DEVELOPMENT.md) | Day-to-day work: repo layout, running parts, migrations, tests. |
| [Git workflow](development/GIT_WORKFLOW.md)     | Branch names, commits, pull requests.                           |
| [Change log](development/CHANGELOG.md)          | Before and after every meaningful change (it is mandatory).     |
| [AGENTS.md](../AGENTS.md)                       | When using an AI coding agent.                                  |
| [ADR template](decisions/ADR_TEMPLATE.md)       | When a change needs an architecture decision record.            |

## 3. Architecture: how it works

| Document                                                                | Covers                                                                                               |
| ----------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| [Services, containers and ports](architecture/SERVICES.md)              | What every process and container does, how they connect, ports.                                      |
| [Architecture](architecture/ARCHITECTURE.md)                            | Goals, boundaries, responsibilities.                                                                 |
| [System flows](architecture/SYSTEM_FLOWS.md)                            | Go-live, playback, chat and recording flows.                                                         |
| [Authentication](architecture/authentication.md)                        | JWT cookies, refresh sessions, CSRF.                                                                 |
| [Streaming](streaming/STREAMING.md)                                     | Ingest, the ABR ladder, HLS, signed playback, replays.                                               |
| [Realtime](realtime/REALTIME.md)                                        | Socket.IO chat, presence, events.                                                                    |
| [Database](database/DATABASE.md)                                        | Prisma conventions and migrations.                                                                   |
| [API guidelines](api/API_GUIDELINES.md) · [Streams API](api/STREAMS.md) | REST conventions and the streaming endpoints. The full reference is at `http://localhost:4000/docs`. |
| [Decisions (ADRs)](decisions/)                                          | Why things are built the way they are (0001–0013).                                                   |

## 4. Product

| Document                            | Covers                                                    |
| ----------------------------------- | --------------------------------------------------------- |
| [Features](product/FEATURES.md)     | Every page and feature, plus what's agreed but not built. |
| [Moderation](product/MODERATION.md) | Channel moderation suite, AutoMod, platform enforcement.  |
| [Roadmap](development/ROADMAP.md)   | Phase history and plan.                                   |

## 5. Operations: production

| Document                                    | Covers                                                  |
| ------------------------------------------- | ------------------------------------------------------- |
| [Deployment](deployment/DEPLOYMENT.md)      | Single-server production with Docker Compose and Caddy. |
| [Azure](deployment/AZURE.md)                | Running it on an Azure VM.                              |
| [Load testing](development/LOAD_TESTING.md) | Measuring capacity; sizing a server.                    |
