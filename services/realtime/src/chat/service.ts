import crypto from 'node:crypto';
import { prisma } from '@streamline/database';
import { chatMessageBodySchema } from '@streamline/validation';
import {
  MOD_REASON_CATEGORIES,
  restrictionNotice,
  type ChatErrorCode,
  type ChatJoinResult,
  type ChatMessageDTO,
  type ChatPermissions,
  type HeldMessageDTO,
  type ModActionPayload,
  type ModReasonCategory
} from '@streamline/types';
import { TtlCache } from '../cache.js';
import { config } from '../config.js';
import type { SocketUser } from '../auth.js';
import type { ChatBus } from '../bus.js';
import { MessageBuffer } from './buffer.js';
import { ChatLimits, UniqueChat, containsLink } from './limits.js';
import { autoModReason, blockedTermIn } from './automod.js';
import { logModAction, notifyUser } from './audit.js';
import {
  canActOn,
  canModerate,
  getSettings,
  getStanding,
  invalidateUser,
  isTrusted,
  markChatted,
  publicSettings,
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

export interface StreamMeta {
  id: string;
  channelId: string;
  status: string;
  visibility: string;
}

export interface SendResult {
  message: ChatMessageDTO;
  /** Set when AutoMod held the message: only moderators see it, until reviewed. */
  held?: HeldMessageDTO;
  /** Chat delay: broadcast to viewers after this many ms. */
  delayMs: number;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const streamCache = new TtlCache<StreamMeta | null>(3000);

const minutesText = (ms: number) => {
  const min = Math.ceil(ms / 60000);
  if (min >= 1440) return `${Math.ceil(min / 1440)} day${min >= 2880 ? 's' : ''}`;
  if (min >= 60) return `${Math.ceil(min / 60)} hour${min >= 120 ? 's' : ''}`;
  return `${min} minute${min === 1 ? '' : 's'}`;
};

function cleanCategory(v: unknown): ModReasonCategory {
  return (MOD_REASON_CATEGORIES as readonly string[]).includes(v as string)
    ? (v as ModReasonCategory)
    : 'other';
}

function cleanReason(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim().slice(0, 300);
  return t || null;
}

export class ChatService {
  private readonly unique: UniqueChat;

  constructor(
    readonly buffer: MessageBuffer,
    private readonly limits: ChatLimits,
    private readonly bus: ChatBus,
    redis: ConstructorParameters<typeof UniqueChat>[0] = null
  ) {
    this.unique = new UniqueChat(redis);
  }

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

  async permissions(channelId: string, user: SocketUser | null): Promise<ChatPermissions> {
    if (!user) {
      return {
        signedIn: false,
        role: null,
        canModerate: false,
        restriction: null,
        warning: null,
        unbanRequest: null
      };
    }
    const [s, appeal] = await Promise.all([
      getStanding(channelId, user),
      prisma.channelUnbanRequest.findFirst({
        where: { channelId, userId: user.id },
        orderBy: { createdAt: 'desc' },
        select: { status: true, createdAt: true, resolution: true }
      })
    ]);
    return {
      signedIn: true,
      role: s.role,
      canModerate: canModerate(s.role),
      restriction: s.restriction
        ? {
            until: s.restriction.until?.toISOString() ?? null,
            category: s.restriction.category,
            reason: s.restriction.reason
          }
        : null,
      warning: s.warning,
      unbanRequest: appeal
        ? {
            status: appeal.status,
            createdAt: appeal.createdAt.toISOString(),
            resolution: appeal.resolution
          }
        : null
    };
  }

  /** Recent visible messages (persisted + still buffered), oldest first. */
  async history(stream: StreamMeta): Promise<ChatMessageDTO[]> {
    const rows = await prisma.chatMessage.findMany({
      where: { streamId: stream.id, deletedAt: null, held: false },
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
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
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

  /** Messages in this stream waiting for review, oldest first. */
  async heldMessages(stream: StreamMeta): Promise<HeldMessageDTO[]> {
    const rows = await prisma.chatMessage.findMany({
      where: { streamId: stream.id, held: true, deletedAt: null },
      orderBy: { createdAt: 'asc' },
      take: 100,
      include: { user: { select: { id: true, username: true, role: true } } }
    });
    const roles = await rolesFor(
      stream.channelId,
      rows.map((r) => ({ id: r.user.id, isAdmin: r.user.role !== 'USER' }))
    );
    return rows.map((r) => ({
      id: r.id,
      streamId: stream.id,
      user: { id: r.user.id, username: r.user.username, role: roles.get(r.user.id) ?? 'viewer' },
      body: r.body,
      createdAt: r.createdAt.toISOString(),
      heldReason: r.heldReason ?? 'Held for review'
    }));
  }

  async join(user: SocketUser | null, streamId: unknown): Promise<ChatJoinResult> {
    const stream = await this.stream(streamId, user);
    const [history, settings, me, channelUsername] = await Promise.all([
      this.history(stream),
      getSettings(stream.channelId),
      this.permissions(stream.channelId, user),
      this.channelName(stream.channelId)
    ]);
    return {
      streamId: stream.id,
      channelId: stream.channelId,
      channelUsername,
      history,
      settings: publicSettings(settings),
      me,
      held: me.canModerate ? await this.heldMessages(stream) : undefined
    };
  }

  async send(user: SocketUser | null, streamId: unknown, rawBody: unknown): Promise<SendResult> {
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
    if (standing.warning) {
      throw new ChatError('WARNED', 'Acknowledge the moderator warning to keep chatting');
    }
    const privileged = canModerate(standing.role);
    const trusted = isTrusted(standing.role);
    if (!settings.chatEnabled && !privileged) {
      throw new ChatError('CHAT_DISABLED', 'The creator turned chat off');
    }
    if (!trusted) {
      if (settings.requireVerifiedEmail && !standing.emailVerified) {
        throw new ChatError('EMAIL_UNVERIFIED', 'Verify your email address to chat here');
      }
      if (settings.minAccountAgeMinutes > 0) {
        const ready = standing.accountCreatedAt.getTime() + settings.minAccountAgeMinutes * 60000;
        if (ready > Date.now()) {
          throw new ChatError(
            'ACCOUNT_TOO_NEW',
            `Your account is too new to chat here. Try again in ${minutesText(ready - Date.now())}.`,
            ready - Date.now()
          );
        }
      }
      if (settings.followersOnly) {
        if (!standing.isFollower) {
          throw new ChatError('FOLLOWERS_ONLY', 'Only followers can chat right now');
        }
        if (settings.followersOnlyMinutes > 0 && standing.followedAt) {
          const ready = standing.followedAt.getTime() + settings.followersOnlyMinutes * 60000;
          if (ready > Date.now()) {
            throw new ChatError(
              'FOLLOWERS_ONLY',
              `Followers can chat after following for ${minutesText(settings.followersOnlyMinutes * 60000)}. Try again in ${minutesText(ready - Date.now())}.`,
              ready - Date.now()
            );
          }
        }
      }
      if (settings.blockLinks && containsLink(body)) {
        throw new ChatError('LINKS_BLOCKED', 'Links are not allowed in this chat');
      }
      if (blockedTermIn(body, settings.blockedTerms)) {
        throw new ChatError('BLOCKED_TERM', 'Your message contains a term the channel blocks');
      }
    }
    const wait = await this.limits.rateLimit(stream.channelId, user.id);
    if (wait > 0) throw new ChatError('RATE_LIMITED', 'You are sending messages too fast', wait);
    if (!trusted) {
      const slow = await this.limits.slowMode(stream.channelId, user.id, settings.slowModeSeconds);
      if (slow > 0) throw new ChatError('SLOW_MODE', `Slow mode is on`, slow);
      if (settings.uniqueChat && (await this.unique.isRepeat(stream.channelId, user.id, body))) {
        throw new ChatError(
          'DUPLICATE_MESSAGE',
          'Unique chat is on: don’t repeat your last message'
        );
      }
    }

    const firstTime = !standing.hasChatted;
    const createdAt = new Date();
    const dto: ChatMessageDTO = {
      id: crypto.randomUUID(),
      streamId: stream.id,
      user: { id: user.id, username: user.username, role: standing.role },
      body,
      createdAt: createdAt.toISOString(),
      ...(firstTime ? { firstTime: true } : {})
    };
    markChatted(stream.channelId, user.id);

    const heldReason = trusted
      ? null
      : autoModReason(body, settings.autoModLevel, settings.allowedTerms);
    if (heldReason) {
      await prisma.chatMessage.create({
        data: {
          id: dto.id,
          streamId: stream.id,
          userId: user.id,
          body,
          createdAt,
          held: true,
          heldReason
        }
      });
      return { message: dto, held: { ...dto, heldReason }, delayMs: 0 };
    }

    this.buffer.add({
      id: dto.id,
      streamId: stream.id,
      userId: user.id,
      body,
      createdAt,
      deletedAt: null,
      deletedById: null
    });
    return { message: dto, delayMs: trusted ? 0 : settings.chatDelaySeconds * 1000 };
  }

  /** Whether a (possibly delayed) message is still visible. */
  async isVisible(messageId: string): Promise<boolean> {
    const pending = this.buffer.get(messageId);
    if (pending) return !pending.deletedAt;
    const row = await prisma.chatMessage.findUnique({
      where: { id: messageId },
      select: { deletedAt: true, held: true }
    });
    return !row || (!row.deletedAt && !row.held);
  }

  private async actorFor(user: SocketUser | null, channelId: string) {
    if (!user) throw new ChatError('UNAUTHENTICATED', 'Log in to moderate');
    const actor = await getStanding(channelId, user);
    if (!canModerate(actor.role)) throw new ChatError('FORBIDDEN', 'You cannot moderate this chat');
    return actor;
  }

  /** Approves (shows) or denies (removes) a message AutoMod held. */
  async review(
    user: SocketUser | null,
    messageId: unknown,
    approve: unknown
  ): Promise<{ streamId: string; message: ChatMessageDTO | null }> {
    if (!user) throw new ChatError('UNAUTHENTICATED', 'Log in to moderate');
    if (typeof messageId !== 'string' || !UUID.test(messageId)) {
      throw new ChatError('NOT_FOUND', 'Message not found');
    }
    const row = await prisma.chatMessage.findUnique({
      where: { id: messageId },
      include: { user: { select: { id: true, username: true, role: true } } }
    });
    if (!row || !row.held || row.deletedAt) throw new ChatError('NOT_FOUND', 'Message not found');
    const stream = await this.stream(row.streamId, user);
    await this.actorFor(user, stream.channelId);
    const now = new Date();
    const ok = approve === true;
    const updated = await prisma.chatMessage.updateMany({
      where: { id: messageId, held: true, deletedAt: null },
      data: ok
        ? { held: false, reviewedById: user.id, reviewedAt: now }
        : {
            held: false,
            reviewedById: user.id,
            reviewedAt: now,
            deletedAt: now,
            deletedById: user.id
          }
    });
    if (updated.count === 0) throw new ChatError('NOT_FOUND', 'Already reviewed');
    await logModAction({
      channelId: stream.channelId,
      actorId: user.id,
      action: ok ? 'HELD_APPROVED' : 'HELD_DENIED',
      targetUserId: row.userId,
      details: { excerpt: row.body.slice(0, 200), heldReason: row.heldReason }
    });
    if (!ok) return { streamId: stream.id, message: null };
    const roles = await rolesFor(stream.channelId, [
      { id: row.user.id, isAdmin: row.user.role !== 'USER' }
    ]);
    return {
      streamId: stream.id,
      message: {
        id: row.id,
        streamId: stream.id,
        user: {
          id: row.user.id,
          username: row.user.username,
          role: roles.get(row.user.id) ?? 'viewer'
        },
        body: row.body,
        createdAt: row.createdAt.toISOString()
      }
    };
  }

  /** A message approved from Studio (via the API), shaped for broadcast. */
  async approvedMessage(messageId: string): Promise<ChatMessageDTO | null> {
    const row = await prisma.chatMessage.findUnique({
      where: { id: messageId },
      include: {
        user: { select: { id: true, username: true, role: true } },
        stream: { select: { userId: true } }
      }
    });
    if (!row || row.held || row.deletedAt) return null;
    const roles = await rolesFor(row.stream.userId, [
      { id: row.user.id, isAdmin: row.user.role !== 'USER' }
    ]);
    return {
      id: row.id,
      streamId: row.streamId,
      user: {
        id: row.user.id,
        username: row.user.username,
        role: roles.get(row.user.id) ?? 'viewer'
      },
      body: row.body,
      createdAt: row.createdAt.toISOString()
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
        select: { id: true, streamId: true, userId: true, body: true, deletedAt: true }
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
      const target = await this.standingOf(stream.channelId, row.userId);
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
    if (!isOwnMessage) {
      await logModAction({
        channelId: stream.channelId,
        actorId: user.id,
        action: 'MESSAGE_DELETED',
        targetUserId: row.userId,
        details: { excerpt: row.body.slice(0, 200) }
      });
    }
    return stream.id;
  }

  private async standingOf(channelId: string, userId: string) {
    const target = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, username: true, role: true }
    });
    if (!target) return null;
    return {
      user: target,
      ...(await getStanding(channelId, {
        id: target.id,
        username: target.username,
        isAdmin: target.role !== 'USER'
      }))
    };
  }

  private async targetFor(user: SocketUser, channelId: string, targetUserId: unknown) {
    if (typeof targetUserId !== 'string' || !UUID.test(targetUserId)) {
      throw new ChatError('NOT_FOUND', 'User not found');
    }
    const actor = await this.actorFor(user, channelId);
    if (targetUserId === user.id) throw new ChatError('FORBIDDEN', 'You cannot moderate yourself');
    const target = await this.standingOf(channelId, targetUserId);
    if (!target) throw new ChatError('NOT_FOUND', 'User not found');
    if (!canActOn(actor.role, target.role)) {
      throw new ChatError('FORBIDDEN', 'You cannot moderate this user');
    }
    return target.user;
  }

  private async channelName(channelId: string) {
    const c = await prisma.user.findUnique({
      where: { id: channelId },
      select: { username: true }
    });
    return c?.username ?? 'the channel';
  }

  /** Times out (seconds) or bans (null) a user in the channel of `streamId`. */
  async restrict(
    user: SocketUser | null,
    payload: ModActionPayload,
    seconds: number | null
  ): Promise<void> {
    if (!user) throw new ChatError('UNAUTHENTICATED', 'Log in to moderate');
    if (seconds !== null && (!Number.isInteger(seconds) || seconds < 10 || seconds > 14 * 86400)) {
      throw new ChatError('INVALID_MESSAGE', 'Timeout must be between 10 seconds and 14 days');
    }
    const stream = await this.stream(payload?.streamId, user);
    const target = await this.targetFor(user, stream.channelId, payload?.userId);
    const category = cleanCategory(payload.category);
    const reason = cleanReason(payload.reason);

    const expiresAt = seconds === null ? null : new Date(Date.now() + seconds * 1000);
    await prisma.channelBan.upsert({
      where: { channelId_userId: { channelId: stream.channelId, userId: target.id } },
      create: {
        channelId: stream.channelId,
        userId: target.id,
        expiresAt,
        createdById: user.id,
        category,
        reason
      },
      update: { expiresAt, createdById: user.id, createdAt: new Date(), category, reason }
    });
    await clearUserMessages(this.buffer, stream.channelId, target.id, user.id);
    invalidateUser(stream.channelId, target.id);
    await this.bus.publish({
      type: 'restriction',
      channelId: stream.channelId,
      userId: target.id,
      until: expiresAt?.toISOString() ?? null,
      clear: true,
      category,
      reason
    });
    await logModAction({
      channelId: stream.channelId,
      actorId: user.id,
      action: seconds === null ? 'BAN' : 'TIMEOUT',
      targetUserId: target.id,
      details: { category, reason, ...(seconds !== null ? { seconds } : {}) }
    });
    const notice = restrictionNotice({
      channel: await this.channelName(stream.channelId),
      kind: seconds === null ? 'ban' : 'timeout',
      seconds,
      category,
      reason
    });
    await notifyUser({
      userId: target.id,
      type: 'CHAT_RESTRICTION',
      actorId: stream.channelId,
      streamId: stream.id,
      ...notice
    });
  }

  /** Issues a warning the user must acknowledge before they can chat again. */
  async warn(user: SocketUser | null, payload: ModActionPayload): Promise<void> {
    if (!user) throw new ChatError('UNAUTHENTICATED', 'Log in to moderate');
    const stream = await this.stream(payload?.streamId, user);
    const target = await this.targetFor(user, stream.channelId, payload?.userId);
    const category = cleanCategory(payload.category);
    const reason = cleanReason(payload.reason);
    await prisma.channelWarning.create({
      data: {
        channelId: stream.channelId,
        userId: target.id,
        category,
        reason,
        createdById: user.id
      }
    });
    invalidateUser(stream.channelId, target.id);
    await this.bus.publish({ type: 'warning', channelId: stream.channelId, userId: target.id });
    await logModAction({
      channelId: stream.channelId,
      actorId: user.id,
      action: 'WARN',
      targetUserId: target.id,
      details: { category, reason }
    });
    await notifyUser({
      userId: target.id,
      type: 'CHAT_WARNING',
      actorId: stream.channelId,
      streamId: stream.id,
      ...restrictionNotice({
        channel: await this.channelName(stream.channelId),
        kind: 'warning',
        category,
        reason
      })
    });
  }

  /** The warned user acknowledges their pending warning(s). */
  async acknowledgeWarning(user: SocketUser | null, streamId: unknown): Promise<string> {
    if (!user) throw new ChatError('UNAUTHENTICATED', 'Log in to chat');
    const stream = await this.stream(streamId, user);
    const res = await prisma.channelWarning.updateMany({
      where: { channelId: stream.channelId, userId: user.id, acknowledgedAt: null },
      data: { acknowledgedAt: new Date() }
    });
    invalidateUser(stream.channelId, user.id);
    if (res.count > 0) {
      await logModAction({
        channelId: stream.channelId,
        actorId: user.id,
        action: 'WARNING_ACKNOWLEDGED',
        targetUserId: user.id
      });
    }
    return stream.channelId;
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
