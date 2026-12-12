# ADR-0006: Realtime Chat Service and Moderation

## Status

Accepted

## Date

2026-12-13

## Context

Phase 4 adds live chat and community moderation (PRD 6.6, 6.7). ADR-0002 chose Socket.io with Redis for fan-out and batched persistence to PostgreSQL. The repository reserves `services/realtime` for this. Chat must scale beyond one process, survive Redis/DB hiccups gracefully, and enforce moderation consistently.

## Decision

1. **Separate service** `services/realtime` (`@streamline/realtime`): Node + Socket.IO on port 4002, started by `pnpm dev` like the API. It shares `@streamline/database`, `@streamline/auth`, `@streamline/types` and `@streamline/validation`.
2. **Authentication** reuses the API's HttpOnly `access_token` cookie, sent with the Socket.IO handshake (`withCredentials`). The web client refreshes the session (`GET /auth/me`) before every (re)connect so an expired 10-minute access token does not silently make a chatter anonymous. Anonymous sockets can read chat but not send.
3. **Origin check** (`allowRequest`) rejects browser connections from other origins (cross-site WebSocket hijacking); CORS is limited to `FRONTEND_URL` with credentials.
4. **Rooms:** `stream:<id>` (messages), `channel:<creatorId>` (settings and user-cleared events), `user:<id>` (personal restriction notices). The `@socket.io/redis-adapter` fans messages out across instances.
5. **Persistence is batched:** messages are broadcast immediately with a server-generated UUID and written with one `createMany` every 300 ms. Deleting a message still in the buffer marks it before it is written. A crash can lose at most one batch window of messages.
6. **Rules enforced on the server for every message:** signed in; stream `STARTING`/`LIVE`; body 1-500 chars with control characters stripped; not banned/timed out; followers-only and link blocking (owner, moderators and admins exempt); per-user rate limit (5 messages / 10 s) and slow mode, both in Redis (`chat:rl:*`, `chat:slow:*`) with an in-process fallback.
7. **Moderation hierarchy:** owner > admin (platform `User.role = ADMIN`) > moderator > viewer. Moderators act on viewers; admins on viewers and moderators; owners on everyone except themselves. Anyone may delete their own message. Timeouts and bans share `channel_bans` (`expires_at` null = permanent) and remove the user's messages from open chats.
8. **Two entry points, one event path:** in-chat actions (delete/timeout/ban) go over the socket; channel management (rules, moderator list, ban list) is REST on the API (`/moderation/*`). Both publish `ChatBusEvent`s on the Redis channel `streamline:chat-events`; every realtime instance invalidates its permission caches (10 s TTL) and emits only to its own sockets (`io.local`), so each client gets exactly one notice.
9. **Viewer counting stays on HTTP heartbeats** (ADR-0005) for now; moving presence onto the chat socket is deferred to keep this change focused.

## Alternatives Considered

### Chat inside the API process

Simpler deployment, but couples long-lived connections and fan-out to request handling and scaling of the API.

### Write-through persistence (one INSERT per message)

Simpler and lossless, but at thousands of messages per minute it becomes the bottleneck; batching cuts writes by an order of magnitude.

### API emitting directly with `@socket.io/redis-emitter`

Would avoid the event bus for REST actions, but adds a second emission path and still needs cache invalidation on every instance.

## Consequences

### Positive

- Chat scales horizontally; moderation applies instantly across instances and tabs.
- One authority (the realtime service) enforces chat rules; the web UI only mirrors them for convenience.

### Negative

- One more process to run and deploy; the browser needs the realtime URL (`NEXT_PUBLIC_REALTIME_URL`).
- Cookie-based socket auth requires the web app, API and realtime service to share a cookie domain in production.
- Up to 300 ms of messages can be lost if the process crashes.

### Risks

- Permission caches can serve a stale role or settings for up to 10 s if a bus event is missed (Redis outage).
- No automated spam/abuse detection beyond rate limits, slow mode and link blocking.

## Affected Components

- `services/realtime` (new), `apps/api` (`modules/moderation`), `apps/web` (`lib/chat.ts`, `ChatPanel`, watch/studio/moderation pages)
- `packages/database` (migration `20261213120000_add_chat_and_moderation`), `packages/types`, `packages/validation`

## Follow-up

- Move viewer presence onto the chat socket (replaces heartbeats).
- Message reporting and blocked-words lists.
