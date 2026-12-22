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
import { prisma } from '@streamline/database';
import type { ModActionPayload, ModReasonCategory } from '@streamline/types';
import {
  getSettings,
  invalidateChannel,
  invalidateUser,
  publicSettings
} from './chat/permissions.js';
import { setNotificationDelivery } from './chat/audit.js';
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
/** Moderators of a stream's chat: held messages and review results go here. */
const modsRoom = (id: string) => `mods:${id}`;

async function latestWarning(channelId: string, userId: string) {
  const w = await prisma.channelWarning.findFirst({
    where: { channelId, userId, acknowledgedAt: null },
    orderBy: { createdAt: 'desc' }
  });
  return w
    ? {
        id: w.id,
        category: w.category as ModReasonCategory,
        reason: w.reason,
        createdAt: w.createdAt.toISOString()
      }
    : null;
}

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
  const chat = new ChatService(buffer, limits, bus, opts.redis?.pub ?? null);

  // Moderation notices (statement of reasons) created here reach the user's open tabs.
  setNotificationDelivery((event) => {
    if (opts.redis?.pub.status === 'ready') {
      void opts.redis.pub
        .publish(NOTIFICATIONS_CHANNEL, JSON.stringify(event))
        .catch(() => undefined);
      return;
    }
    for (const userId of event.userIds) {
      io.local.to(userRoom(userId)).emit('notification:new', event.notification);
    }
  });

  // Cross-instance events: invalidate caches, then emit to this instance's sockets only.
  await bus.start((event: ChatEvent) => {
    void (async () => {
      if (event.type === 'user-suspended') {
        // Open sockets still carry the user captured at connect time: drop them. The web
        // client reconnects once and, being suspended, comes back as a guest.
        io.local.in(userRoom(event.userId)).disconnectSockets(true);
        return;
      }
      if (event.type === 'settings' || event.type === 'moderators') {
        invalidateChannel(event.channelId);
        if (event.type === 'settings') {
          const settings = publicSettings(await getSettings(event.channelId));
          io.local
            .to(channelRoom(event.channelId))
            .emit('chat:settings', { channelId: event.channelId, settings });
        }
        return;
      }
      if (event.type === 'message-deleted') {
        buffer.markDeleted(event.messageId, 'staff');
        io.local
          .to(streamRoom(event.streamId))
          .emit('chat:deleted', { messageId: event.messageId });
        return;
      }
      if (event.type === 'held-resolved') {
        io.local
          .to(modsRoom(event.streamId))
          .emit('chat:held-resolved', { messageId: event.messageId, approved: event.approved });
        if (event.approved) {
          const message = await chat.approvedMessage(event.messageId);
          if (message) io.local.to(streamRoom(event.streamId)).emit('chat:message', message);
        }
        return;
      }
      invalidateUser(event.channelId, event.userId);
      if (event.type === 'warning') {
        io.local.to(userRoom(event.userId)).emit('chat:warning', {
          channelId: event.channelId,
          warning: await latestWarning(event.channelId, event.userId)
        });
        return;
      }
      if (event.clear) {
        io.local
          .to(channelRoom(event.channelId))
          .emit('chat:user-cleared', { userId: event.userId });
      }
      io.local.to(userRoom(event.userId)).emit('chat:restriction', {
        channelId: event.channelId,
        restriction:
          event.until === undefined
            ? null
            : { until: event.until, category: event.category ?? null, reason: event.reason ?? null }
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
        if (result.me.canModerate) await socket.join(modsRoom(result.streamId));
        return result;
      })
    );

    socket.on('chat:leave', async ({ streamId } = { streamId: '' }) => {
      if (typeof streamId !== 'string') return;
      const meta = await chat.stream(streamId, user).catch(() => null);
      await socket.leave(streamRoom(streamId));
      await socket.leave(modsRoom(streamId));
      // The web app joins one stream's chat at a time, so the channel room goes too.
      if (meta) await socket.leave(channelRoom(meta.channelId));
    });

    socket.on(
      'chat:send',
      handle(async ({ streamId, body }: { streamId: string; body: string }) => {
        const { message, held, delayMs } = await chat.send(user, streamId, body);
        if (held) {
          io.to(modsRoom(message.streamId)).emit('chat:held', held);
          return { held: true };
        }
        if (delayMs > 0) {
          // Chat delay: the sender and moderators see it now (so mods can remove it first);
          // everyone else after the delay, unless it was deleted meanwhile.
          socket.emit('chat:message', message);
          io.to(modsRoom(message.streamId)).emit('chat:message', message);
          setTimeout(() => {
            void chat
              .isVisible(message.id)
              .then((visible) => {
                if (visible) io.to(streamRoom(message.streamId)).emit('chat:message', message);
              })
              .catch((err) => reportError(err, '[realtime] delayed message failed'));
          }, delayMs);
          return { delayedMs: delayMs };
        }
        io.to(streamRoom(message.streamId)).emit('chat:message', message);
        return {};
      })
    );

    socket.on(
      'chat:ack-warning',
      handle(async ({ streamId }: { streamId: string }) => {
        const channelId = await chat.acknowledgeWarning(user, streamId);
        if (user) {
          io.to(userRoom(user.id)).emit('chat:warning', {
            channelId,
            warning: await latestWarning(channelId, user.id)
          });
        }
        return undefined;
      })
    );

    socket.on(
      'mod:review',
      handle(async ({ messageId, approve }: { messageId: string; approve: boolean }) => {
        const { streamId, message } = await chat.review(user, messageId, approve);
        io.to(modsRoom(streamId)).emit('chat:held-resolved', { messageId, approved: !!message });
        if (message) io.to(streamRoom(streamId)).emit('chat:message', message);
        return undefined;
      })
    );

    socket.on(
      'mod:warn',
      handle(async (p: ModActionPayload) => {
        await chat.warn(user, p);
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
      handle(async (p: ModActionPayload & { seconds: number }) => {
        await chat.restrict(user, p, p?.seconds);
        return undefined;
      })
    );

    socket.on(
      'mod:ban',
      handle(async (p: ModActionPayload) => {
        await chat.restrict(user, p, null);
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
