import { prisma, Prisma } from '@streamline/database';
import {
  CHAT_EVENTS_CHANNEL,
  restrictionNotice,
  type AutoModLevel,
  type BanEntry,
  type ChannelModSettings,
  type ChatBusEvent,
  type ChatRole,
  type HeldMessageDTO,
  type ModActionDTO,
  type ModActionType,
  type ModLogPage,
  type ModOverview,
  type ModReasonCategory,
  type ModUserCard,
  type ModerableChannel,
  type ModeratorEntry,
  type UnbanRequestDTO,
  type UnbanRequestStatus
} from '@streamline/types';
import type { BanRequestInput, ChatSettingsInput, WarnRequestInput } from '@streamline/validation';
import { getRedis, redisReady } from '../../lib/redis.js';
import { imageUrl } from '../../lib/user.js';
import { notifyModeration } from '../notifications/notifications.service.js';
import { StreamError } from '../streams/streams.service.js';

const DEFAULTS: ChannelModSettings = {
  chatEnabled: true,
  slowModeSeconds: 0,
  followersOnly: false,
  followersOnlyMinutes: 0,
  minAccountAgeMinutes: 0,
  requireVerifiedEmail: false,
  uniqueChat: false,
  chatDelaySeconds: 0,
  blockLinks: false,
  autoModLevel: 0,
  rules: null,
  shieldMode: false,
  blockedTerms: [],
  allowedTerms: []
};

/** What Shield Mode turns on (the previous values are restored when it is turned off). */
export const SHIELD_PRESET = {
  slowModeSeconds: 30,
  followersOnly: true,
  followersOnlyMinutes: 10,
  minAccountAgeMinutes: 7 * 1440,
  requireVerifiedEmail: true,
  uniqueChat: true,
  blockLinks: true,
  autoModLevel: 3
} as const;
type ShieldKey = keyof typeof SHIELD_PRESET;

/** After a denied unban request, the user must wait this long to ask again. */
export const APPEAL_COOLDOWN_MS = 7 * 86400 * 1000;

/** Who is acting, on which channel. Owners can do everything; moderators a subset. */
export interface ModContext {
  channelId: string;
  actorId: string;
  role: 'owner' | 'moderator';
}

const forbidden = (msg = 'Only the channel owner can do this') =>
  new StreamError(403, 'FORBIDDEN', msg);

/** Tell realtime instances to refresh caches and update open chats. Best effort. */
async function publish(event: ChatBusEvent): Promise<void> {
  if (!redisReady()) return;
  await getRedis()
    .publish(CHAT_EVENTS_CHANNEL, JSON.stringify(event))
    .catch(() => undefined);
}

async function userByName(username: string) {
  const user = await prisma.user.findUnique({
    where: { username: username.toLowerCase() },
    select: { id: true, username: true, role: true }
  });
  if (!user) throw new StreamError(404, 'USER_NOT_FOUND', 'User not found');
  return user;
}

async function log(
  ctx: ModContext,
  action: ModActionType,
  targetUserId: string | null,
  details?: Record<string, unknown>
): Promise<void> {
  await prisma.channelModAction.create({
    data: {
      channelId: ctx.channelId,
      actorId: ctx.actorId,
      action,
      targetUserId,
      details: (details as Prisma.InputJsonValue | undefined) ?? Prisma.JsonNull
    }
  });
}

async function usernames(ids: (string | null | undefined)[]): Promise<Map<string, string>> {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  if (!list.length) return new Map();
  const rows = await prisma.user.findMany({
    where: { id: { in: list } },
    select: { id: true, username: true }
  });
  return new Map(rows.map((r) => [r.id, r.username]));
}

async function channelName(channelId: string) {
  const c = await prisma.user.findUnique({ where: { id: channelId }, select: { username: true } });
  return c?.username ?? 'the channel';
}

const toSettings = (
  row: Prisma.ChannelChatSettingsGetPayload<Record<string, never>> | null
): ChannelModSettings =>
  row
    ? {
        chatEnabled: row.chatEnabled,
        slowModeSeconds: row.slowModeSeconds,
        followersOnly: row.followersOnly,
        followersOnlyMinutes: row.followersOnlyMinutes,
        minAccountAgeMinutes: row.minAccountAgeMinutes,
        requireVerifiedEmail: row.requireVerifiedEmail,
        uniqueChat: row.uniqueChat,
        chatDelaySeconds: row.chatDelaySeconds,
        blockLinks: row.blockLinks,
        autoModLevel: Math.min(3, Math.max(0, row.autoModLevel)) as AutoModLevel,
        rules: row.rules,
        shieldMode: row.shieldMode,
        blockedTerms: row.blockedTerms,
        allowedTerms: row.allowedTerms
      }
    : DEFAULTS;

/** The role a user has in a channel's chat. */
async function roleIn(channelId: string, user: { id: string; role: string }): Promise<ChatRole> {
  if (user.id === channelId) return 'owner';
  const [mod, vip] = await Promise.all([
    prisma.channelModerator.findUnique({
      where: { channelId_userId: { channelId, userId: user.id } }
    }),
    prisma.channelVip.findUnique({ where: { channelId_userId: { channelId, userId: user.id } } })
  ]);
  if (mod) return 'moderator';
  if (user.role !== 'USER') return 'admin';
  return vip ? 'vip' : 'viewer';
}

/** Mirrors realtime's hierarchy: moderators act on viewers/VIPs only; nobody acts on the owner. */
async function assertCanActOn(ctx: ModContext, target: { id: string; role: string }) {
  if (target.id === ctx.actorId)
    throw new StreamError(400, 'CANNOT_MODERATE_SELF', 'You cannot moderate yourself');
  const role = await roleIn(ctx.channelId, target);
  if (role === 'owner')
    throw new StreamError(400, 'CANNOT_MODERATE_OWNER', 'You cannot moderate the channel owner');
  if (ctx.role === 'moderator' && role !== 'viewer' && role !== 'vip') {
    throw forbidden('Moderators cannot act on other moderators or staff');
  }
}

/** Moderation of a channel by its owner or one of its moderators. */
export class ModerationService {
  /** Resolves the channel being moderated: your own, or `channel` if you moderate it. */
  async context(actorId: string, channel?: string): Promise<ModContext> {
    if (!channel) return { channelId: actorId, actorId, role: 'owner' };
    const owner = await userByName(channel);
    if (owner.id === actorId) return { channelId: actorId, actorId, role: 'owner' };
    const mod = await prisma.channelModerator.findUnique({
      where: { channelId_userId: { channelId: owner.id, userId: actorId } }
    });
    if (!mod) throw forbidden('You are not a moderator of this channel');
    return { channelId: owner.id, actorId, role: 'moderator' };
  }

  /** Your channel plus every channel you moderate. */
  async channels(userId: string): Promise<ModerableChannel[]> {
    const [me, modOf] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: { id: true, username: true, displayName: true }
      }),
      prisma.channelModerator.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        select: { channel: { select: { id: true, username: true, displayName: true } } }
      })
    ]);
    return [
      ...(me ? [{ ...me, role: 'owner' as const }] : []),
      ...modOf.map((m) => ({ ...m.channel, role: 'moderator' as const }))
    ];
  }

  async overview(ctx: ModContext): Promise<ModOverview> {
    const week = new Date(Date.now() - 7 * 86400 * 1000);
    const now = new Date();
    const inChannel = { stream: { userId: ctx.channelId } };
    const actions = await prisma.channelModAction.groupBy({
      by: ['action'],
      where: { channelId: ctx.channelId, createdAt: { gte: week } },
      _count: { _all: true }
    });
    const count = (a: ModActionType) => actions.find((x) => x.action === a)?._count._all ?? 0;
    const [
      messages,
      removed,
      held,
      approved,
      activeBans,
      activeTimeouts,
      pendingHeld,
      pendingUnban,
      moderators,
      vips,
      live
    ] = await Promise.all([
      prisma.chatMessage.count({ where: { ...inChannel, createdAt: { gte: week } } }),
      prisma.chatMessage.count({
        where: { ...inChannel, createdAt: { gte: week }, deletedAt: { not: null } }
      }),
      prisma.chatMessage.count({
        where: { ...inChannel, createdAt: { gte: week }, heldReason: { not: null } }
      }),
      prisma.chatMessage.count({
        where: {
          ...inChannel,
          createdAt: { gte: week },
          heldReason: { not: null },
          reviewedAt: { not: null },
          deletedAt: null
        }
      }),
      prisma.channelBan.count({ where: { channelId: ctx.channelId, expiresAt: null } }),
      prisma.channelBan.count({ where: { channelId: ctx.channelId, expiresAt: { gt: now } } }),
      prisma.chatMessage.count({ where: { ...inChannel, held: true, deletedAt: null } }),
      prisma.channelUnbanRequest.count({ where: { channelId: ctx.channelId, status: 'PENDING' } }),
      prisma.channelModerator.count({ where: { channelId: ctx.channelId } }),
      prisma.channelVip.count({ where: { channelId: ctx.channelId } }),
      prisma.stream.findFirst({
        where: { userId: ctx.channelId, status: { in: ['LIVE', 'STARTING'] } },
        select: { id: true, title: true }
      })
    ]);
    return {
      week: {
        messages,
        removed,
        held,
        approved,
        timeouts: count('TIMEOUT'),
        bans: count('BAN'),
        warnings: count('WARN')
      },
      activeBans,
      activeTimeouts,
      pendingHeld,
      pendingUnbanRequests: pendingUnban,
      moderators,
      vips,
      live
    };
  }

  async getSettings(channelId: string): Promise<ChannelModSettings> {
    return toSettings(await prisma.channelChatSettings.findUnique({ where: { channelId } }));
  }

  async updateSettings(ctx: ModContext, input: ChatSettingsInput): Promise<ChannelModSettings> {
    if (ctx.role !== 'owner') throw forbidden();
    const before = await this.getSettings(ctx.channelId);
    await prisma.channelChatSettings.upsert({
      where: { channelId: ctx.channelId },
      create: { channelId: ctx.channelId, ...input },
      update: input
    });
    const changed = Object.keys(input).filter(
      (k) =>
        JSON.stringify(before[k as keyof ChannelModSettings]) !==
        JSON.stringify(input[k as keyof ChatSettingsInput])
    );
    if (changed.length) await log(ctx, 'SETTINGS_UPDATED', null, { changed });
    await publish({ type: 'settings', channelId: ctx.channelId });
    return this.getSettings(ctx.channelId);
  }

  /** Shield Mode: one switch that applies strict protections and restores the previous ones. */
  async setShield(ctx: ModContext, enabled: boolean): Promise<ChannelModSettings> {
    const current = await this.getSettings(ctx.channelId);
    if (current.shieldMode === enabled) return current;
    if (enabled) {
      const snapshot = Object.fromEntries(
        (Object.keys(SHIELD_PRESET) as ShieldKey[]).map((k) => [k, current[k]])
      );
      await prisma.channelChatSettings.upsert({
        where: { channelId: ctx.channelId },
        create: {
          channelId: ctx.channelId,
          ...SHIELD_PRESET,
          shieldMode: true,
          shieldSnapshot: snapshot
        },
        update: { ...SHIELD_PRESET, shieldMode: true, shieldSnapshot: snapshot }
      });
    } else {
      const row = await prisma.channelChatSettings.findUnique({
        where: { channelId: ctx.channelId }
      });
      const snap = (row?.shieldSnapshot ?? {}) as Partial<Record<ShieldKey, never>>;
      const restore = Object.fromEntries(
        (Object.keys(SHIELD_PRESET) as ShieldKey[]).map((k) => [k, snap[k] ?? DEFAULTS[k]])
      );
      await prisma.channelChatSettings.update({
        where: { channelId: ctx.channelId },
        data: { ...restore, shieldMode: false, shieldSnapshot: Prisma.DbNull }
      });
    }
    await log(ctx, enabled ? 'SHIELD_ON' : 'SHIELD_OFF', null);
    await publish({ type: 'settings', channelId: ctx.channelId });
    return this.getSettings(ctx.channelId);
  }

  async listModerators(channelId: string): Promise<ModeratorEntry[]> {
    const rows = await prisma.channelModerator.findMany({
      where: { channelId },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true, user: { select: { username: true } } }
    });
    return rows.map((r) => ({ username: r.user.username, addedAt: r.createdAt.toISOString() }));
  }

  async addModerator(ctx: ModContext, username: string): Promise<ModeratorEntry[]> {
    if (ctx.role !== 'owner') throw forbidden();
    const user = await userByName(username);
    if (user.id === ctx.channelId) {
      throw new StreamError(400, 'CANNOT_MODERATE_SELF', 'You already own this channel');
    }
    const existing = await prisma.channelModerator.findUnique({
      where: { channelId_userId: { channelId: ctx.channelId, userId: user.id } }
    });
    if (!existing) {
      await prisma.channelModerator.create({ data: { channelId: ctx.channelId, userId: user.id } });
      // A moderator is more than a VIP: keep one role.
      await prisma.channelVip.deleteMany({ where: { channelId: ctx.channelId, userId: user.id } });
      await log(ctx, 'MOD_ADDED', user.id);
    }
    await publish({ type: 'moderators', channelId: ctx.channelId });
    return this.listModerators(ctx.channelId);
  }

  async removeModerator(ctx: ModContext, username: string): Promise<ModeratorEntry[]> {
    if (ctx.role !== 'owner') throw forbidden();
    const user = await userByName(username);
    const res = await prisma.channelModerator.deleteMany({
      where: { channelId: ctx.channelId, userId: user.id }
    });
    if (res.count) await log(ctx, 'MOD_REMOVED', user.id);
    await publish({ type: 'moderators', channelId: ctx.channelId });
    return this.listModerators(ctx.channelId);
  }

  async listVips(channelId: string): Promise<ModeratorEntry[]> {
    const rows = await prisma.channelVip.findMany({
      where: { channelId },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true, user: { select: { username: true } } }
    });
    return rows.map((r) => ({ username: r.user.username, addedAt: r.createdAt.toISOString() }));
  }

  async addVip(ctx: ModContext, username: string): Promise<ModeratorEntry[]> {
    if (ctx.role !== 'owner') throw forbidden();
    const user = await userByName(username);
    if (user.id === ctx.channelId) {
      throw new StreamError(400, 'CANNOT_MODERATE_SELF', 'You already own this channel');
    }
    const mod = await prisma.channelModerator.findUnique({
      where: { channelId_userId: { channelId: ctx.channelId, userId: user.id } }
    });
    if (mod)
      throw new StreamError(400, 'ALREADY_MODERATOR', 'Moderators already bypass chat filters');
    const existing = await prisma.channelVip.findUnique({
      where: { channelId_userId: { channelId: ctx.channelId, userId: user.id } }
    });
    if (!existing) {
      await prisma.channelVip.create({ data: { channelId: ctx.channelId, userId: user.id } });
      await log(ctx, 'VIP_ADDED', user.id);
    }
    await publish({ type: 'moderators', channelId: ctx.channelId });
    return this.listVips(ctx.channelId);
  }

  async removeVip(ctx: ModContext, username: string): Promise<ModeratorEntry[]> {
    if (ctx.role !== 'owner') throw forbidden();
    const user = await userByName(username);
    const res = await prisma.channelVip.deleteMany({
      where: { channelId: ctx.channelId, userId: user.id }
    });
    if (res.count) await log(ctx, 'VIP_REMOVED', user.id);
    await publish({ type: 'moderators', channelId: ctx.channelId });
    return this.listVips(ctx.channelId);
  }

  /** Active bans and timeouts (expired timeouts are omitted). */
  async listBans(channelId: string): Promise<BanEntry[]> {
    const rows = await prisma.channelBan.findMany({
      where: { channelId, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      orderBy: { createdAt: 'desc' },
      select: {
        expiresAt: true,
        reason: true,
        category: true,
        createdAt: true,
        createdById: true,
        user: { select: { username: true } }
      }
    });
    const names = await usernames(rows.map((r) => r.createdById));
    return rows.map((r) => ({
      username: r.user.username,
      expiresAt: r.expiresAt?.toISOString() ?? null,
      reason: r.reason,
      category: (r.category as ModReasonCategory | null) ?? null,
      createdAt: r.createdAt.toISOString(),
      createdBy: names.get(r.createdById) ?? null
    }));
  }

  async ban(ctx: ModContext, input: BanRequestInput): Promise<BanEntry[]> {
    const user = await userByName(input.username);
    if (user.id === ctx.channelId) {
      throw new StreamError(400, 'CANNOT_BAN_SELF', 'You cannot ban yourself');
    }
    await assertCanActOn(ctx, user);
    const seconds = input.durationSeconds ?? null;
    const expiresAt = seconds ? new Date(Date.now() + seconds * 1000) : null;
    const reason = input.reason || null;
    await prisma.channelBan.upsert({
      where: { channelId_userId: { channelId: ctx.channelId, userId: user.id } },
      create: {
        channelId: ctx.channelId,
        userId: user.id,
        expiresAt,
        reason,
        category: input.category,
        createdById: ctx.actorId
      },
      update: {
        expiresAt,
        reason,
        category: input.category,
        createdById: ctx.actorId,
        createdAt: new Date()
      }
    });
    // Hide their messages in the channel's live chat (realtime removes them from open chats).
    const active = await prisma.stream.findMany({
      where: { userId: ctx.channelId, status: { in: ['STARTING', 'LIVE'] } },
      select: { id: true }
    });
    await prisma.chatMessage.updateMany({
      where: { userId: user.id, deletedAt: null, streamId: { in: active.map((s) => s.id) } },
      data: { deletedAt: new Date(), deletedById: ctx.actorId }
    });
    await publish({
      type: 'restriction',
      channelId: ctx.channelId,
      userId: user.id,
      until: expiresAt?.toISOString() ?? null,
      clear: true,
      category: input.category,
      reason
    });
    await log(ctx, seconds ? 'TIMEOUT' : 'BAN', user.id, {
      category: input.category,
      reason,
      ...(seconds ? { seconds } : {})
    });
    await notifyModeration({
      userId: user.id,
      type: 'CHAT_RESTRICTION',
      actorId: ctx.channelId,
      ...restrictionNotice({
        channel: await channelName(ctx.channelId),
        kind: seconds ? 'timeout' : 'ban',
        seconds,
        category: input.category,
        reason
      })
    });
    return this.listBans(ctx.channelId);
  }

  async unban(ctx: ModContext, username: string): Promise<BanEntry[]> {
    const user = await userByName(username);
    const res = await prisma.channelBan.deleteMany({
      where: { channelId: ctx.channelId, userId: user.id }
    });
    if (res.count) await log(ctx, 'UNBAN', user.id);
    await publish({ type: 'restriction', channelId: ctx.channelId, userId: user.id });
    return this.listBans(ctx.channelId);
  }

  async warn(ctx: ModContext, input: WarnRequestInput): Promise<void> {
    const user = await userByName(input.username);
    await assertCanActOn(ctx, user);
    const reason = input.reason || null;
    await prisma.channelWarning.create({
      data: {
        channelId: ctx.channelId,
        userId: user.id,
        category: input.category,
        reason,
        createdById: ctx.actorId
      }
    });
    await publish({ type: 'warning', channelId: ctx.channelId, userId: user.id });
    await log(ctx, 'WARN', user.id, { category: input.category, reason });
    await notifyModeration({
      userId: user.id,
      type: 'CHAT_WARNING',
      actorId: ctx.channelId,
      ...restrictionNotice({
        channel: await channelName(ctx.channelId),
        kind: 'warning',
        category: input.category,
        reason
      })
    });
  }

  /** Messages AutoMod is holding for review, oldest first. */
  async listHeld(channelId: string): Promise<HeldMessageDTO[]> {
    const rows = await prisma.chatMessage.findMany({
      where: { held: true, deletedAt: null, stream: { userId: channelId } },
      orderBy: { createdAt: 'asc' },
      take: 200,
      include: {
        user: { select: { id: true, username: true } },
        stream: { select: { title: true } }
      }
    });
    return rows.map((r) => ({
      id: r.id,
      streamId: r.streamId,
      streamTitle: r.stream.title,
      user: { id: r.user.id, username: r.user.username, role: 'viewer' },
      body: r.body,
      createdAt: r.createdAt.toISOString(),
      heldReason: r.heldReason ?? 'Held for review'
    }));
  }

  async reviewHeld(ctx: ModContext, messageId: string, approve: boolean): Promise<void> {
    const row = await prisma.chatMessage.findFirst({
      where: { id: messageId, held: true, deletedAt: null, stream: { userId: ctx.channelId } },
      select: { id: true, streamId: true, userId: true, body: true, heldReason: true }
    });
    if (!row) throw new StreamError(404, 'NOT_FOUND', 'Message not found or already reviewed');
    const now = new Date();
    await prisma.chatMessage.update({
      where: { id: row.id },
      data: approve
        ? { held: false, reviewedById: ctx.actorId, reviewedAt: now }
        : {
            held: false,
            reviewedById: ctx.actorId,
            reviewedAt: now,
            deletedAt: now,
            deletedById: ctx.actorId
          }
    });
    await log(ctx, approve ? 'HELD_APPROVED' : 'HELD_DENIED', row.userId, {
      excerpt: row.body.slice(0, 200),
      heldReason: row.heldReason
    });
    await publish({
      type: 'held-resolved',
      streamId: row.streamId,
      messageId: row.id,
      approved: approve
    });
  }

  private async unbanDTOs(
    rows: Prisma.ChannelUnbanRequestGetPayload<{
      include: { user: { select: { id: true; username: true } } };
    }>[],
    channelId: string
  ): Promise<UnbanRequestDTO[]> {
    const [names, bans] = await Promise.all([
      usernames(rows.map((r) => r.resolvedById)),
      prisma.channelBan.findMany({
        where: { channelId, userId: { in: rows.map((r) => r.userId) } },
        select: { userId: true, category: true, reason: true, createdAt: true, expiresAt: true }
      })
    ]);
    const banBy = new Map(bans.map((b) => [b.userId, b]));
    return rows.map((r) => {
      const ban = banBy.get(r.userId);
      const active = ban && (ban.expiresAt === null || ban.expiresAt > new Date());
      return {
        id: r.id,
        username: r.user.username,
        message: r.message,
        status: r.status,
        createdAt: r.createdAt.toISOString(),
        resolvedAt: r.resolvedAt?.toISOString() ?? null,
        resolvedBy: r.resolvedById ? (names.get(r.resolvedById) ?? null) : null,
        resolution: r.resolution,
        ban: active
          ? {
              category: (ban.category as ModReasonCategory | null) ?? null,
              reason: ban.reason,
              createdAt: ban.createdAt.toISOString()
            }
          : null
      };
    });
  }

  async listUnbanRequests(
    channelId: string,
    status?: UnbanRequestStatus
  ): Promise<UnbanRequestDTO[]> {
    const rows = await prisma.channelUnbanRequest.findMany({
      where: { channelId, ...(status ? { status } : {}) },
      orderBy: { createdAt: status === 'PENDING' ? 'asc' : 'desc' },
      take: 100,
      include: { user: { select: { id: true, username: true } } }
    });
    return this.unbanDTOs(rows, channelId);
  }

  /** A banned viewer asks the channel to lift their ban. */
  async requestUnban(userId: string, channelUsername: string, message: string): Promise<void> {
    const channel = await userByName(channelUsername);
    const ban = await prisma.channelBan.findUnique({
      where: { channelId_userId: { channelId: channel.id, userId } }
    });
    if (!ban || ban.expiresAt !== null) {
      throw new StreamError(
        400,
        'NOT_BANNED',
        'Only permanent bans can be appealed; timeouts end on their own'
      );
    }
    const last = await prisma.channelUnbanRequest.findFirst({
      where: { channelId: channel.id, userId },
      orderBy: { createdAt: 'desc' }
    });
    if (last?.status === 'PENDING') {
      throw new StreamError(
        409,
        'REQUEST_PENDING',
        'Your unban request is already waiting for review'
      );
    }
    if (
      last?.status === 'DENIED' &&
      last.resolvedAt &&
      last.resolvedAt.getTime() > ban.createdAt.getTime() &&
      Date.now() - last.resolvedAt.getTime() < APPEAL_COOLDOWN_MS
    ) {
      throw new StreamError(
        429,
        'APPEAL_COOLDOWN',
        'Your last request was denied. You can ask again 7 days after it.'
      );
    }
    await prisma.channelUnbanRequest.create({ data: { channelId: channel.id, userId, message } });
    const requester = await prisma.user.findUnique({
      where: { id: userId },
      select: { username: true }
    });
    await notifyModeration({
      userId: channel.id,
      type: 'UNBAN_REQUEST',
      actorId: userId,
      title: `@${requester?.username ?? 'someone'} asked to be unbanned from your chat`,
      body: message.slice(0, 200)
    });
  }

  async resolveUnbanRequest(
    ctx: ModContext,
    id: string,
    approve: boolean,
    resolution?: string
  ): Promise<UnbanRequestDTO> {
    const req = await prisma.channelUnbanRequest.findFirst({
      where: { id, channelId: ctx.channelId },
      include: { user: { select: { id: true, username: true } } }
    });
    if (!req) throw new StreamError(404, 'NOT_FOUND', 'Request not found');
    if (req.status !== 'PENDING')
      throw new StreamError(409, 'ALREADY_RESOLVED', 'Already resolved');
    const updated = await prisma.channelUnbanRequest.update({
      where: { id },
      data: {
        status: approve ? 'APPROVED' : 'DENIED',
        resolvedById: ctx.actorId,
        resolvedAt: new Date(),
        resolution: resolution || null
      },
      include: { user: { select: { id: true, username: true } } }
    });
    if (approve) {
      await prisma.channelBan.deleteMany({
        where: { channelId: ctx.channelId, userId: req.userId }
      });
      await publish({ type: 'restriction', channelId: ctx.channelId, userId: req.userId });
    }
    await log(ctx, approve ? 'UNBAN_REQUEST_APPROVED' : 'UNBAN_REQUEST_DENIED', req.userId, {
      resolution: resolution || null
    });
    const name = await channelName(ctx.channelId);
    await notifyModeration({
      userId: req.userId,
      type: 'UNBAN_RESOLVED',
      actorId: ctx.channelId,
      title: approve
        ? `Your unban request for @${name}'s chat was approved`
        : `Your unban request for @${name}'s chat was denied`,
      body: approve
        ? `You can chat again.${resolution ? ` Note: “${resolution}”.` : ''}`
        : `${resolution ? `Note: “${resolution}”. ` : ''}You can send a new request in 7 days.`
    });
    return (await this.unbanDTOs([updated], ctx.channelId))[0];
  }

  private async toActions(
    rows: Prisma.ChannelModActionGetPayload<Record<string, never>>[]
  ): Promise<ModActionDTO[]> {
    const names = await usernames(rows.flatMap((r) => [r.actorId, r.targetUserId]));
    return rows.map((r) => ({
      id: r.id,
      action: r.action as ModActionType,
      actor: r.actorId ? (names.get(r.actorId) ?? null) : null,
      target: r.targetUserId ? (names.get(r.targetUserId) ?? null) : null,
      details: (r.details as Record<string, unknown> | null) ?? null,
      createdAt: r.createdAt.toISOString()
    }));
  }

  async log(
    channelId: string,
    q: { action?: string; target?: string; before?: string; limit: number }
  ): Promise<ModLogPage> {
    let targetUserId: string | undefined;
    if (q.target) {
      const t = await prisma.user.findUnique({
        where: { username: q.target },
        select: { id: true }
      });
      if (!t) return { actions: [], nextCursor: null };
      targetUserId = t.id;
    }
    let cursorDate: Date | undefined;
    if (q.before) {
      const c = await prisma.channelModAction.findFirst({
        where: { id: q.before, channelId },
        select: { createdAt: true }
      });
      cursorDate = c?.createdAt;
    }
    const rows = await prisma.channelModAction.findMany({
      where: {
        channelId,
        ...(q.action ? { action: q.action } : {}),
        ...(targetUserId ? { targetUserId } : {}),
        ...(cursorDate ? { createdAt: { lt: cursorDate } } : {})
      },
      orderBy: { createdAt: 'desc' },
      take: q.limit + 1
    });
    const page = rows.slice(0, q.limit);
    return {
      actions: await this.toActions(page),
      nextCursor: rows.length > q.limit ? page[page.length - 1].id : null
    };
  }

  /** Everything moderators know about one viewer in this channel. */
  async userCard(ctx: ModContext, username: string): Promise<ModUserCard> {
    const user = await prisma.user.findUnique({
      where: { username: username.toLowerCase() },
      select: {
        id: true,
        username: true,
        displayName: true,
        avatarKey: true,
        createdAt: true,
        emailVerifiedAt: true,
        role: true
      }
    });
    if (!user) throw new StreamError(404, 'USER_NOT_FOUND', 'User not found');
    const inChannel = { userId: user.id, stream: { userId: ctx.channelId } };
    const [role, follow, messageCount, first, recent, ban, actions, grouped, notes] =
      await Promise.all([
        roleIn(ctx.channelId, user),
        prisma.follow.findUnique({
          where: { followerId_followingId: { followerId: user.id, followingId: ctx.channelId } }
        }),
        prisma.chatMessage.count({ where: inChannel }),
        prisma.chatMessage.findFirst({
          where: inChannel,
          orderBy: { createdAt: 'asc' },
          select: { createdAt: true }
        }),
        prisma.chatMessage.findMany({
          where: inChannel,
          orderBy: { createdAt: 'desc' },
          take: 25,
          select: {
            id: true,
            body: true,
            createdAt: true,
            deletedAt: true,
            held: true,
            stream: { select: { title: true } }
          }
        }),
        prisma.channelBan.findUnique({
          where: { channelId_userId: { channelId: ctx.channelId, userId: user.id } }
        }),
        prisma.channelModAction.findMany({
          where: { channelId: ctx.channelId, targetUserId: user.id },
          orderBy: { createdAt: 'desc' },
          take: 30
        }),
        prisma.channelModAction.groupBy({
          by: ['action'],
          where: { channelId: ctx.channelId, targetUserId: user.id },
          _count: { _all: true }
        }),
        prisma.channelUserNote.findMany({
          where: { channelId: ctx.channelId, userId: user.id },
          orderBy: { createdAt: 'desc' },
          take: 50
        })
      ]);
    const n = (a: ModActionType) => grouped.find((g) => g.action === a)?._count._all ?? 0;
    const names = await usernames([ban?.createdById, ...notes.map((x) => x.authorId)]);
    const active = ban && (ban.expiresAt === null || ban.expiresAt > new Date());
    return {
      id: user.id,
      username: user.username,
      displayName: user.displayName,
      avatarUrl: imageUrl(user.avatarKey),
      accountCreatedAt: user.createdAt.toISOString(),
      emailVerified: !!user.emailVerifiedAt,
      role,
      followedAt: follow?.createdAt.toISOString() ?? null,
      messageCount,
      firstMessageAt: first?.createdAt.toISOString() ?? null,
      recentMessages: recent.map((m) => ({
        id: m.id,
        body: m.body,
        createdAt: m.createdAt.toISOString(),
        deleted: !!m.deletedAt,
        held: m.held,
        streamTitle: m.stream.title
      })),
      restriction: active
        ? {
            until: ban.expiresAt?.toISOString() ?? null,
            category: (ban.category as ModReasonCategory | null) ?? null,
            reason: ban.reason,
            createdAt: ban.createdAt.toISOString(),
            createdBy: names.get(ban.createdById) ?? null
          }
        : null,
      counts: {
        timeouts: n('TIMEOUT'),
        bans: n('BAN'),
        warnings: n('WARN'),
        deleted: n('MESSAGE_DELETED') + n('HELD_DENIED')
      },
      history: await this.toActions(actions),
      notes: notes.map((x) => ({
        id: x.id,
        author: names.get(x.authorId) ?? null,
        body: x.body,
        createdAt: x.createdAt.toISOString()
      }))
    };
  }

  async addNote(ctx: ModContext, username: string, body: string): Promise<void> {
    const user = await userByName(username);
    await prisma.channelUserNote.create({
      data: { channelId: ctx.channelId, userId: user.id, authorId: ctx.actorId, body }
    });
    await log(ctx, 'NOTE_ADDED', user.id);
  }

  async deleteNote(ctx: ModContext, id: string): Promise<void> {
    const note = await prisma.channelUserNote.findFirst({
      where: { id, channelId: ctx.channelId }
    });
    if (!note) throw new StreamError(404, 'NOT_FOUND', 'Note not found');
    if (ctx.role !== 'owner' && note.authorId !== ctx.actorId) {
      throw forbidden('You can only delete your own notes');
    }
    await prisma.channelUserNote.delete({ where: { id } });
  }
}

export const moderationService = new ModerationService();
