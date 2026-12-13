import crypto from 'node:crypto';
import { prisma } from '@streamline/database';
import { chatMessageBodySchema } from '@streamline/validation';
import type {
  ChatErrorCode,
  ChatJoinResult,
  ChatMessageDTO,
  ChatPermissions
} from '@streamline/types';
import { TtlCache } from '../cache.js';
import { config } from '../config.js';
import type { SocketUser } from '../auth.js';
import type { ChatBus } from '../bus.js';
import { MessageBuffer } from './buffer.js';
import { ChatLimits, containsLink } from './limits.js';
import {
  canActOn,
  canModerate,
  getSettings,
  getStanding,
  invalidateUser,
  rolesFor
} from './permissions.js';

export class ChatError extends Error {
  constructor(
    public code: ChatErrorCode,
    message: string,
    public retryAfterMs?: number
  ) {
    super(message);
  }
}

interface StreamMeta {
  id: string;
  channelId: string;
  status: string;
  visibility: string;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const streamCache = new TtlCache<StreamMeta | null>(3000);

export class ChatService {
  constructor(
    readonly buffer: MessageBuffer,
    private readonly limits: ChatLimits,
    private readonly bus: ChatBus
  ) {}

  async stream(streamId: unknown, viewer: SocketUser | null): Promise<StreamMeta> {
    if (typeof streamId !== 'string' || !UUID.test(streamId)) {
      throw new ChatError('NOT_FOUND', 'Stream not found');
    }
    let meta = streamCache.get(streamId);
    if (meta === undefined) {
      const row = await prisma.stream.findUnique({
        where: { id: streamId },
        select: { id: true, userId: true, status: true, visibility: true }
      });
      meta = row
        ? { id: row.id, channelId: row.userId, status: row.status, visibility: row.visibility }
        : null;
      streamCache.set(streamId, meta);
    }
    if (!meta || (meta.visibility === 'PRIVATE' && meta.channelId !== viewer?.id)) {
      throw new ChatError('NOT_FOUND', 'Stream not found');
    }
    return meta;
  }

  private async permissions(channelId: string, user: SocketUser | null): Promise<ChatPermissions> {
    if (!user) return { signedIn: false, role: null, canModerate: false, restriction: null };
    const s = await getStanding(channelId, user);
    return {
      signedIn: true,
      role: s.role,
      canModerate: canModerate(s.role),
      restriction: s.restriction ? { until: s.restriction.until?.toISOString() ?? null } : null
    };
  }

  /** Recent visible messages (persisted + still buffered), oldest first. */
  async history(stream: StreamMeta): Promise<ChatMessageDTO[]> {
    const rows = await prisma.chatMessage.findMany({
      where: { streamId: stream.id, deletedAt: null },
      orderBy: { createdAt: 'desc' },
      take: config.chat.historySize,
      include: { user: { select: { id: true, username: true, role: true } } }
    });
    const pending = this.buffer.forStream(stream.id).filter((m) => !m.deletedAt);
    const pendingUsers = pending.length
      ? await prisma.user.findMany({
          where: { id: { in: [...new Set(pending.map((m) => m.userId))] } },
          select: { id: true, username: true, role: true }
        })
      : [];
    const byId = new Map([...rows.map((r) => r.user), ...pendingUsers].map((u) => [u.id, u]));
    const roles = await rolesFor(
      stream.channelId,
      [...byId.values()].map((u) => ({ id: u.id, isAdmin: u.role !== 'USER' }))
    );
    const seen = new Set<string>();
    return [
      ...rows
        .reverse()
        .map((r) => ({ id: r.id, userId: r.userId, body: r.body, createdAt: r.createdAt })),
      ...pending
    ]
      .filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)))
      .slice(-config.chat.historySize)
      .map((m) => {
        const u = byId.get(m.userId)!;
        return {
          id: m.id,
          streamId: stream.id,
          user: { id: u.id, username: u.username, role: roles.get(u.id) ?? 'viewer' },
          body: m.body,
          createdAt: m.createdAt.toISOString()
        };
      });
  }

  async join(user: SocketUser | null, streamId: unknown): Promise<ChatJoinResult> {
    const stream = await this.stream(streamId, user);
    const [history, settings, me] = await Promise.all([
      this.history(stream),
      getSettings(stream.channelId),
      this.permissions(stream.channelId, user)
    ]);
    return { streamId: stream.id, channelId: stream.channelId, history, settings, me };
  }

  async send(
    user: SocketUser | null,
    streamId: unknown,
    rawBody: unknown
  ): Promise<ChatMessageDTO> {
    if (!user) throw new ChatError('UNAUTHENTICATED', 'Log in to chat');
    const stream = await this.stream(streamId, user);
    if (stream.status !== 'LIVE' && stream.status !== 'STARTING') {
      throw new ChatError('CHAT_CLOSED', 'Chat opens when the stream is live');
    }
    const parsed = chatMessageBodySchema.safeParse(rawBody);
    if (!parsed.success) {
      throw new ChatError('INVALID_MESSAGE', parsed.error.issues[0]?.message ?? 'Invalid message');
    }
    const body = parsed.data;
    const [standing, settings] = await Promise.all([
      getStanding(stream.channelId, user),
      getSettings(stream.channelId)
    ]);
    if (standing.restriction) {
      const until = standing.restriction.until;
      throw until
        ? new ChatError('TIMED_OUT', 'You are timed out in this chat', until.getTime() - Date.now())
        : new ChatError('BANNED', 'You are banned from this chat');
    }
    const privileged = canModerate(standing.role);
    if (!privileged) {
      if (settings.followersOnly && !standing.isFollower) {
        throw new ChatError('FOLLOWERS_ONLY', 'Only followers can chat right now');
      }
      if (settings.blockLinks && containsLink(body)) {
        throw new ChatError('LINKS_BLOCKED', 'Links are not allowed in this chat');
      }
    }
    const wait = await this.limits.rateLimit(stream.channelId, user.id);
    if (wait > 0) throw new ChatError('RATE_LIMITED', 'You are sending messages too fast', wait);
    if (!privileged) {
      const slow = await this.limits.slowMode(stream.channelId, user.id, settings.slowModeSeconds);
      if (slow > 0) throw new ChatError('SLOW_MODE', `Slow mode is on`, slow);
    }

    const message = {
      id: crypto.randomUUID(),
      streamId: stream.id,
      userId: user.id,
      body,
      createdAt: new Date(),
      deletedAt: null,
      deletedById: null
    };
    this.buffer.add(message);
    return {
      id: message.id,
      streamId: stream.id,
      user: { id: user.id, username: user.username, role: standing.role },
      body,
      createdAt: message.createdAt.toISOString()
    };
  }

  /** Soft-deletes one message. Returns its stream id. */
  async deleteMessage(user: SocketUser | null, messageId: unknown): Promise<string> {
    if (!user) throw new ChatError('UNAUTHENTICATED', 'Log in to moderate');
    if (typeof messageId !== 'string' || !UUID.test(messageId)) {
      throw new ChatError('NOT_FOUND', 'Message not found');
    }
    const lookup = () =>
      prisma.chatMessage.findUnique({
        where: { id: messageId },
        select: { id: true, streamId: true, userId: true, deletedAt: true }
      });
    let row = this.buffer.get(messageId) ?? (await lookup());
    if (!row) {
      // The message may be mid-flush (taken out of the buffer, not yet committed). Wait for the
      // in-flight write and look again before reporting it missing.
      await this.buffer.flush();
      row = this.buffer.get(messageId) ?? (await lookup());
    }
    if (!row) throw new ChatError('NOT_FOUND', 'Message not found');
    const stream = await this.stream(row.streamId, user);
    const actor = await getStanding(stream.channelId, user);
    const isOwnMessage = row.userId === user.id;
    if (!isOwnMessage) {
      if (!canModerate(actor.role))
        throw new ChatError('FORBIDDEN', 'You cannot delete this message');
      const author = await prisma.user.findUnique({
        where: { id: row.userId },
        select: { id: true, username: true, role: true }
      });
      const target = author
        ? await getStanding(stream.channelId, {
            id: author.id,
            username: author.username,
            isAdmin: author.role !== 'USER'
          })
        : null;
      if (target && !canActOn(actor.role, target.role)) {
        throw new ChatError('FORBIDDEN', 'You cannot delete this message');
      }
    }
    if (!this.buffer.markDeleted(messageId, user.id)) {
      await prisma.chatMessage.update({
        where: { id: messageId },
        data: { deletedAt: new Date(), deletedById: user.id }
      });
    }
    return stream.id;
  }

  /** Times out (seconds) or bans (null) a user in the channel of `streamId`. */
  async restrict(
    user: SocketUser | null,
    streamId: unknown,
    targetUserId: unknown,
    seconds: number | null
  ): Promise<void> {
    if (!user) throw new ChatError('UNAUTHENTICATED', 'Log in to moderate');
    if (typeof targetUserId !== 'string' || !UUID.test(targetUserId)) {
      throw new ChatError('NOT_FOUND', 'User not found');
    }
    if (seconds !== null && (!Number.isInteger(seconds) || seconds < 10 || seconds > 7 * 86400)) {
      throw new ChatError('INVALID_MESSAGE', 'Timeout must be between 10 seconds and 7 days');
    }
    const stream = await this.stream(streamId, user);
    const actor = await getStanding(stream.channelId, user);
    if (!canModerate(actor.role)) throw new ChatError('FORBIDDEN', 'You cannot moderate this chat');
    if (targetUserId === user.id) throw new ChatError('FORBIDDEN', 'You cannot moderate yourself');
    const target = await prisma.user.findUnique({
      where: { id: targetUserId },
      select: { id: true, username: true, role: true }
    });
    if (!target) throw new ChatError('NOT_FOUND', 'User not found');
    const targetStanding = await getStanding(stream.channelId, {
      id: target.id,
      username: target.username,
      isAdmin: target.role !== 'USER'
    });
    if (!canActOn(actor.role, targetStanding.role)) {
      throw new ChatError('FORBIDDEN', 'You cannot moderate this user');
    }

    const expiresAt = seconds === null ? null : new Date(Date.now() + seconds * 1000);
    await prisma.channelBan.upsert({
      where: { channelId_userId: { channelId: stream.channelId, userId: target.id } },
      create: { channelId: stream.channelId, userId: target.id, expiresAt, createdById: user.id },
      update: { expiresAt, createdById: user.id, createdAt: new Date() }
    });
    await clearUserMessages(this.buffer, stream.channelId, target.id, user.id);
    invalidateUser(stream.channelId, target.id);
    await this.bus.publish({
      type: 'restriction',
      channelId: stream.channelId,
      userId: target.id,
      until: expiresAt?.toISOString() ?? null,
      clear: true
    });
  }
}

/** Soft-deletes a user's messages in the channel's currently active streams. */
export async function clearUserMessages(
  buffer: MessageBuffer,
  channelId: string,
  userId: string,
  by: string
): Promise<void> {
  const active = await prisma.stream.findMany({
    where: { userId: channelId, status: { in: ['STARTING', 'LIVE'] } },
    select: { id: true }
  });
  for (const s of active) buffer.markUserDeleted(s.id, userId, by);
  await prisma.chatMessage.updateMany({
    where: { userId, deletedAt: null, streamId: { in: active.map((s) => s.id) } },
    data: { deletedAt: new Date(), deletedById: by }
  });
}
