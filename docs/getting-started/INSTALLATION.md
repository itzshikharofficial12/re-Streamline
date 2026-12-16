# Local installation

Step-by-step setup of a full StreamLine instance on your machine: web app, API, chat, the live
video pipeline, replays and email. It takes about 10 minutes, most of it Docker image downloads.

Before you start, check [`REQUIREMENTS.md`](REQUIREMENTS.md).

## 1. Clone and configure

```bash
git clone https://github.com/itzshikharofficial12/re-Streamline.git
cd re-Streamline
cp .env.example .env
corepack enable          # once per machine; provides the pinned pnpm version
```

The defaults in `.env` work as they are. See [Configuration](#configuration) for what you might change.

## 2. Install dependencies

```bash
pnpm install
pnpm db:generate   # generate the Prisma client
pnpm build                                                # build shared packages once
```

`pnpm install` does not generate the Prisma client, and the apps import the shared packages
(`packages/types`, `validation`, `auth`, `database`) from their built output, so run both
commands once after cloning. Run them again after pulling changes to `schema.prisma` or the
shared packages.

## 3. Start the infrastructure

```bash
docker compose up -d
docker compose ps        # postgres, redis, minio and hls-origin should become "healthy"
```

The first run builds the transcoder image (FFmpeg) and pulls the others. This starts:

| Container               | Purpose                                                      |
| ----------------------- | ------------------------------------------------------------ |
| `streamline-postgres`   | Database                                                     |
| `streamline-redis`      | Cache, rate limits, pub/sub between services                 |
| `streamline-minio`      | S3-compatible storage for replays, thumbnails, avatars       |
| `streamline-mediamtx`   | Receives live video (browser WebRTC/WHIP and OBS RTMP)       |
| `streamline-transcoder` | FFmpeg: converts live video into multi-quality HLS + replays |
| `streamline-hls-origin` | nginx: serves live and replay video and images to viewers    |
| `streamline-mailpit`    | Catches outgoing email so you can read it locally            |

What each one does in detail: [`docs/architecture/SERVICES.md`](../architecture/SERVICES.md).

## 4. Create the database tables

```bash
pnpm db:migrate
```

This applies every migration in `packages/database/prisma/migrations`. It also adds the
default categories (Gaming, Music, Tech & Coding, …).

## 5. Start the apps

```bash
pnpm dev
```

| App      | URL                                                   |
| -------- | ----------------------------------------------------- |
| Web      | http://localhost:3000                                 |
| API      | http://localhost:4000 (health: `/health`)             |
| API docs | http://localhost:4000/docs (OpenAPI: `/openapi.json`) |
| Realtime | http://localhost:4002 (health: `/health`)             |

Every app reads the root `.env`, and the web app picks up its `NEXT_PUBLIC_*` values from it too.

## 6. Create your admin account

```bash
pnpm create-admin you@example.com yourname --super
```

You are prompted for a password (or set `NEW_PASSWORD` for non-interactive use). `--super` makes
the account a super admin, which can manage staff and see the audit log. Without it you get a
regular admin. If the email already belongs to an account, that account is promoted instead.

Ordinary accounts are created through **Sign up** in the web app.

## 7. Check that it works

1. **Sign up / log in** at http://localhost:3000. Verification emails land in **Mailpit** at
   http://localhost:8025.
2. **Go live from the browser:** Creator Studio → **Go live** → create a stream → source **Webcam** → allow camera and microphone →
   start the broadcast.
3. **Watch it** in a second (private) browser window from the home page. The player switches
   between qualities, and the chat works.
4. **End the stream.** A few seconds later the replay appears on your channel and under Studio →
   Recordings.

### Optional: go live with OBS (RTMP)

In the stream manager (Studio → your stream), switch the source to **Streaming software** and generate a stream
key. Copy both values into OBS under **Settings → Stream → Service: Custom**:

- Server: `rtmp://localhost:1935/live`
- Stream key: `<your-username>?user=publisher&pass=<key>`. Studio builds this for you; the
  key is shown only once, and generating a new one invalidates the old one.

Without OBS you can publish a synthetic test pattern (FFmpeg runs in Docker):

```bash
scripts/media/test-publish.sh <username> <stream-key> 300
```

## Everyday commands

| Task                              | Command                                                              |
| --------------------------------- | -------------------------------------------------------------------- |
| Start everything                  | `docker compose up -d && pnpm dev`                                   |
| Stop the apps                     | `Ctrl+C` in the `pnpm dev` terminal                                  |
| Stop the containers (keep data)   | `docker compose down`                                                |
| **Wipe all local data**           | `docker compose down -v` then repeat steps 3–4 and 6                 |
| Container logs                    | `docker compose logs -f transcoder` (or any service name)            |
| Rebuild after transcoder changes  | `docker compose up -d --build transcoder`                            |
| Reload nginx after config changes | `docker compose up -d --force-recreate hls-origin`                   |
| Reset a user's password           | `pnpm --filter @streamline/api reset-password <email>`               |
| Browse stored files               | MinIO console at http://localhost:9001 (`minioadmin` / `minioadmin`) |
| Open the database                 | `docker exec -it streamline-postgres psql -U postgres -d streamline` |

## Configuration

Everything is in `.env` (documented inline in `.env.example`). The values you are most likely to touch:

| Variable                           | Default                        | Meaning                                                                                                                       |
| ---------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `API_PORT` / `NEXT_PUBLIC_API_URL` | 4000 / `http://localhost:4000` | Change both together if port 4000 is taken, then restart `pnpm dev` and run `docker compose up -d --force-recreate mediamtx`. |
| `POSTGRES_PORT` / `DATABASE_URL`   | 5434                           | Change both together.                                                                                                         |
| `LADDER_MAX_JOBS`                  | 4                              | Live streams that get the multi-quality ladder; the rest are passed through at source quality. Lower it on small machines.    |
| `LIVE_DVR_SECONDS`                 | 1200                           | How far viewers can rewind a live stream (disk cost about 0.7 GB per stream at 1200).                                         |
| `RECORDING_ENABLED`                | true                           | Save every broadcast as a replay.                                                                                             |
| `SMTP_URL`                         | `smtp://localhost:1025`        | Mailpit locally; a real SMTP provider in production.                                                                          |
| `SENTRY_DSN`                       | empty                          | Optional error monitoring.                                                                                                    |

## Problems?

See [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md). For contributing changes, continue with
[`CONTRIBUTING.md`](../../CONTRIBUTING.md) and
[`docs/development/DEVELOPMENT.md`](../development/DEVELOPMENT.md).
