# Realtime Architecture

Live chat and moderation run in `services/realtime` (Socket.IO, port 4002). See ADR-0006 for the reasoning.

```text
Browser (socket.io-client, cookie auth)
   │  WebSocket
   ▼
Realtime service ──► PostgreSQL (batched message writes, bans, moderators, settings)
   │      ▲
   │      └── Redis pub/sub `streamline:chat-events`  ◄── API /moderation/* (REST)
   ▼
@socket.io/redis-adapter ──► other realtime instances ──► their sockets
```

## Connecting

```ts
io(NEXT_PUBLIC_REALTIME_URL, { withCredentials: true, transports: ['websocket'] });
```

The HttpOnly `access_token` cookie identifies the user; without it the socket is anonymous (read-only). Browser connections from origins other than `FRONTEND_URL` are rejected.

## Events

All client events take an acknowledgement callback receiving `ChatAck<T>`: `{ ok: true, data }` or `{ ok: false, error: { code, message, retryAfterMs? } }`. Types live in `packages/types` (`ChatClientEvents`, `ChatServerEvents`).

| Direction | Event               | Payload                         | Notes                                                                                                                                              |
| --------- | ------------------- | ------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| C → S     | `chat:join`         | `{ streamId }`                  | Ack: `{ history (last 50), settings, me, channelId }`                                                                                              |
| C → S     | `chat:leave`        | `{ streamId }`                  |                                                                                                                                                    |
| C → S     | `chat:send`         | `{ streamId, body }`            | Errors: `UNAUTHENTICATED`, `CHAT_CLOSED`, `INVALID_MESSAGE`, `RATE_LIMITED`, `SLOW_MODE`, `FOLLOWERS_ONLY`, `LINKS_BLOCKED`, `BANNED`, `TIMED_OUT` |
| C → S     | `mod:delete`        | `{ messageId }`                 | Own message, or a moderator acting on a lower role                                                                                                 |
| C → S     | `mod:timeout`       | `{ streamId, userId, seconds }` | 10 s to 7 days                                                                                                                                     |
| C → S     | `mod:ban`           | `{ streamId, userId }`          | Permanent                                                                                                                                          |
| S → C     | `chat:message`      | `ChatMessageDTO`                | To `stream:<id>`                                                                                                                                   |
| S → C     | `chat:deleted`      | `{ messageId }`                 |                                                                                                                                                    |
| S → C     | `chat:user-cleared` | `{ userId }`                    | After a timeout/ban                                                                                                                                |
| S → C     | `chat:settings`     | `{ channelId, settings }`       | Slow mode / followers-only / link blocking changed                                                                                                 |
| S → C     | `chat:restriction`  | `{ channelId, restriction }`    | Only to the affected user; `null` when lifted                                                                                                      |

## Rules

- Messages: 1-500 characters, control characters removed, only while the stream is `STARTING` or `LIVE`.
- Rate limit: 5 messages per 10 s per user per channel. Slow mode, followers-only and link blocking apply to viewers only.
- Hierarchy: owner > admin > moderator > viewer.

## Moderation REST (API)

Scoped to the signed-in creator's own channel (`/moderation`): `GET/PATCH /settings`, `GET /moderators`, `PUT/DELETE /moderators/:username`, `GET /bans`, `POST /bans { username, durationSeconds?, reason? }`, `DELETE /bans/:username`. Every change publishes a chat event so open chats update immediately.

## Reliability

- Clients reconnect automatically and re-join (fresh history) on reconnect.
- Messages are written in batches every 300 ms; at most one batch window can be lost on a crash.
- Without Redis, a single instance still works (local limits and events); multiple instances need Redis.
- Viewer counts still use HTTP heartbeats (ADR-0005).
