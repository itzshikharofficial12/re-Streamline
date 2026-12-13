import type { Server as HttpServer } from 'node:http';
import { Server, type Socket } from 'socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import type { Redis } from 'ioredis';
import {
  NOTIFICATIONS_CHANNEL,
  type ChatAck,
  type ChatClientEvents,
  type ChatServerEvents,
  type NotificationPushEvent
} from '@streamline/types';
import { authenticate, type SocketUser } from './auth.js';
import { ChatBus, type ChatEvent } from './bus.js';
import { config } from './config.js';
import { MessageBuffer } from './chat/buffer.js';
import { ChatLimits } from './chat/limits.js';
import { getSettings, invalidateChannel, invalidateUser } from './chat/permissions.js';
import { ChatError, ChatService } from './chat/service.js';
import { reportError } from './monitoring.js';

interface SocketData {
  user: SocketUser | null;
}

type ChatSocket = Socket<ChatClientEvents, ChatServerEvents, Record<string, never>, SocketData>;
type ChatServer = Server<ChatClientEvents, ChatServerEvents, Record<string, never>, SocketData>;

export interface RealtimeOptions {
  /** Redis connections; pass nulls to run without Redis (single instance, tests). */
  redis: { pub: Redis; sub: Redis; adapterSub: Redis } | null;
  frontendUrl?: string;
}

const streamRoom = (id: string) => `stream:${id}`;
const channelRoom = (id: string) => `channel:${id}`;
const userRoom = (id: string) => `user:${id}`;

function toError(err: unknown): ChatAck['error'] {
  if (err instanceof ChatError) {
    return { code: err.code, message: err.message, retryAfterMs: err.retryAfterMs };
  }
  reportError(err, '[realtime] unexpected error');
  return { code: 'INTERNAL_ERROR', message: 'Something went wrong' };
}

/** Wraps a handler so it always answers its ack, with errors mapped to ChatAck. */
function handle<P, T>(fn: (p: P) => Promise<T>) {
  return async (payload: P, ack?: (r: ChatAck<T>) => void) => {
    const reply = typeof ack === 'function' ? ack : () => undefined;
    try {
      const data = await fn(payload ?? ({} as P));
      reply({ ok: true, data });
    } catch (err) {
      reply({ ok: false, error: toError(err) });
    }
  };
}

export async function createRealtimeServer(httpServer: HttpServer, opts: RealtimeOptions) {
  const frontendOrigin = new URL(opts.frontendUrl ?? config.frontendUrl).origin;
  const io: ChatServer = new Server(httpServer, {
    cors: { origin: frontendOrigin, credentials: true },
    // Browsers always send Origin on cross-origin WebSocket/polling requests; reject other
    // sites (cross-site WebSocket hijacking). Non-browser clients send no Origin.
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      callback(null, !origin || origin === frontendOrigin);
    },
    maxHttpBufferSize: 16 * 1024
  });

  if (opts.redis) io.adapter(createAdapter(opts.redis.pub, opts.redis.adapterSub));

  const buffer = new MessageBuffer(config.chat.flushIntervalMs);
  buffer.start();
  const limits = new ChatLimits(
    opts.redis?.pub ?? null,
    config.chat.rateLimitCount,
    config.chat.rateLimitWindowMs
  );
  const bus = new ChatBus(opts.redis?.pub ?? null, opts.redis?.sub ?? null);
  const chat = new ChatService(buffer, limits, bus);

  // Cross-instance events: invalidate caches, then emit to this instance's sockets only.
  await bus.start((event: ChatEvent) => {
    void (async () => {
      if (event.type === 'settings' || event.type === 'moderators') {
        invalidateChannel(event.channelId);
        if (event.type === 'settings') {
          const settings = await getSettings(event.channelId);
          io.local
            .to(channelRoom(event.channelId))
            .emit('chat:settings', { channelId: event.channelId, settings });
        }
        return;
      }
      invalidateUser(event.channelId, event.userId);
      if (event.clear) {
        io.local
          .to(channelRoom(event.channelId))
          .emit('chat:user-cleared', { userId: event.userId });
      }
      io.local.to(userRoom(event.userId)).emit('chat:restriction', {
        channelId: event.channelId,
        restriction: event.until === undefined ? null : { until: event.until }
      });
    })().catch((err) => reportError(err, '[realtime] event handling failed'));
  });

  // Notifications published by the API: deliver to each user's sockets on this instance.
  if (opts.redis) {
    const sub = opts.redis.sub;
    sub.on('message', (channel, raw) => {
      if (channel !== NOTIFICATIONS_CHANNEL) return;
      try {
        const event = JSON.parse(raw) as NotificationPushEvent;
        for (const userId of event.userIds) {
          io.local.to(userRoom(userId)).emit('notification:new', event.notification);
        }
      } catch {
        // ignore malformed events
      }
    });
    await sub.subscribe(NOTIFICATIONS_CHANNEL).catch(() => undefined);
  }

  io.use(async (socket, next) => {
    socket.data.user = await authenticate(socket.handshake.headers);
    next();
  });

  io.on('connection', (socket: ChatSocket) => {
    const user = socket.data.user;
    if (user) void socket.join(userRoom(user.id));

    socket.on(
      'chat:join',
      handle(async ({ streamId }: { streamId: string }) => {
        const result = await chat.join(user, streamId);
        await socket.join([streamRoom(result.streamId), channelRoom(result.channelId)]);
        return result;
      })
    );

    socket.on('chat:leave', async ({ streamId } = { streamId: '' }) => {
      if (typeof streamId !== 'string') return;
      const meta = await chat.stream(streamId, user).catch(() => null);
      await socket.leave(streamRoom(streamId));
      // The web app joins one stream's chat at a time, so the channel room goes too.
      if (meta) await socket.leave(channelRoom(meta.channelId));
    });

    socket.on(
      'chat:send',
      handle(async ({ streamId, body }: { streamId: string; body: string }) => {
        const message = await chat.send(user, streamId, body);
        io.to(streamRoom(message.streamId)).emit('chat:message', message);
        return undefined;
      })
    );

    socket.on(
      'mod:delete',
      handle(async ({ messageId }: { messageId: string }) => {
        const streamId = await chat.deleteMessage(user, messageId);
        io.to(streamRoom(streamId)).emit('chat:deleted', { messageId });
        return undefined;
      })
    );

    socket.on(
      'mod:timeout',
      handle(async (p: { streamId: string; userId: string; seconds: number }) => {
        await chat.restrict(user, p.streamId, p.userId, p.seconds);
        return undefined;
      })
    );

    socket.on(
      'mod:ban',
      handle(async (p: { streamId: string; userId: string }) => {
        await chat.restrict(user, p.streamId, p.userId, null);
        return undefined;
      })
    );
  });

  return {
    io,
    buffer,
    async close() {
      await buffer.stop();
      await new Promise<void>((resolve) => io.close(() => resolve()));
    }
  };
}
