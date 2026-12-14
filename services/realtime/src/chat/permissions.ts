import { prisma } from '@streamline/database';
import type {
  AutoModLevel,
  ChannelModSettings,
  ChatRole,
  ChatSettings,
  ChatWarning,
  ModReasonCategory
} from '@streamline/types';
import { TtlCache } from '../cache.js';
import { config } from '../config.js';
import type { SocketUser } from '../auth.js';

export const DEFAULT_SETTINGS: ChannelModSettings = {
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

export interface Standing {
  role: ChatRole;
  /** Active ban/timeout; until null = permanent. */
  restriction: {
    until: Date | null;
    category: ModReasonCategory | null;
    reason: string | null;
  } | null;
  isFollower: boolean;
  followedAt: Date | null;
  accountCreatedAt: Date;
  emailVerified: boolean;
  warning: ChatWarning | null;
  /** Has sent at least one message in this channel before. */
  hasChatted: boolean;
}

const settingsCache = new TtlCache<ChannelModSettings>(config.chat.cacheTtlMs);
const standingCache = new TtlCache<Standing>(config.chat.cacheTtlMs);

export const canModerate = (role: ChatRole | null) =>
  role === 'owner' || role === 'moderator' || role === 'admin';

/** Bypasses chat filters (slow mode, AutoMod, links, delay, ...). */
export const isTrusted = (role: ChatRole | null) => canModerate(role) || role === 'vip';

/** Moderators cannot act on the owner, admins or other moderators; owners can act on anyone but themselves. */
export function canActOn(actor: ChatRole, target: ChatRole): boolean {
  if (target === 'owner') return false;
  const plain = target === 'viewer' || target === 'vip';
  if (actor === 'owner') return true;
  if (actor === 'admin') return plain || target === 'moderator';
  if (actor === 'moderator') return plain;
  return false;
}

/** The public part of the settings (term lists stay private to moderators). */
export function publicSettings(s: ChannelModSettings): ChatSettings {
  return {
    chatEnabled: s.chatEnabled,
    slowModeSeconds: s.slowModeSeconds,
    followersOnly: s.followersOnly,
    followersOnlyMinutes: s.followersOnlyMinutes,
    minAccountAgeMinutes: s.minAccountAgeMinutes,
    requireVerifiedEmail: s.requireVerifiedEmail,
    uniqueChat: s.uniqueChat,
    chatDelaySeconds: s.chatDelaySeconds,
    blockLinks: s.blockLinks,
    autoModLevel: s.autoModLevel,
    rules: s.rules,
    shieldMode: s.shieldMode
  };
}

export async function getSettings(channelId: string): Promise<ChannelModSettings> {
  const cached = settingsCache.get(channelId);
  if (cached) return cached;
  const row = await prisma.channelChatSettings.findUnique({ where: { channelId } });
  const settings: ChannelModSettings = row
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
    : DEFAULT_SETTINGS;
  settingsCache.set(channelId, settings);
  return settings;
}

export async function getStanding(channelId: string, user: SocketUser): Promise<Standing> {
  const key = `${channelId}:${user.id}`;
  const cached = standingCache.get(key);
  if (cached && (!cached.restriction?.until || cached.restriction.until > new Date()))
    return cached;

  const [moderator, vip, ban, follow, account, warning, chatted] = await Promise.all([
    prisma.channelModerator.findUnique({
      where: { channelId_userId: { channelId, userId: user.id } }
    }),
    prisma.channelVip.findUnique({ where: { channelId_userId: { channelId, userId: user.id } } }),
    prisma.channelBan.findUnique({ where: { channelId_userId: { channelId, userId: user.id } } }),
    prisma.follow.findUnique({
      where: { followerId_followingId: { followerId: user.id, followingId: channelId } }
    }),
    prisma.user.findUnique({
      where: { id: user.id },
      select: { createdAt: true, emailVerifiedAt: true }
    }),
    prisma.channelWarning.findFirst({
      where: { channelId, userId: user.id, acknowledgedAt: null },
      orderBy: { createdAt: 'desc' }
    }),
    prisma.chatMessage.findFirst({
      where: { userId: user.id, stream: { userId: channelId } },
      select: { id: true }
    })
  ]);
  const role: ChatRole =
    user.id === channelId
      ? 'owner'
      : moderator
        ? 'moderator'
        : user.isAdmin
          ? 'admin'
          : vip
            ? 'vip'
            : 'viewer';
  const active = ban && (ban.expiresAt === null || ban.expiresAt > new Date());
  const standing: Standing = {
    role,
    restriction: active
      ? {
          until: ban.expiresAt,
          category: (ban.category as ModReasonCategory | null) ?? null,
          reason: ban.reason
        }
      : null,
    isFollower: !!follow,
    followedAt: follow?.createdAt ?? null,
    accountCreatedAt: account?.createdAt ?? new Date(),
    emailVerified: !!account?.emailVerifiedAt,
    warning: warning
      ? {
          id: warning.id,
          category: warning.category as ModReasonCategory,
          reason: warning.reason,
          createdAt: warning.createdAt.toISOString()
        }
      : null,
    hasChatted: !!chatted
  };
  standingCache.set(key, standing);
  return standing;
}

/** Marks that the user has now chatted in the channel (keeps the cached standing in sync). */
export function markChatted(channelId: string, userId: string): void {
  const cached = standingCache.get(`${channelId}:${userId}`);
  if (cached) cached.hasChatted = true;
}

/** Roles of several users in one channel (for message badges in history). */
export async function rolesFor(
  channelId: string,
  users: { id: string; isAdmin: boolean }[]
): Promise<Map<string, ChatRole>> {
  const ids = users.map((u) => u.id);
  const [mods, vips] = await Promise.all([
    prisma.channelModerator.findMany({
      where: { channelId, userId: { in: ids } },
      select: { userId: true }
    }),
    prisma.channelVip.findMany({
      where: { channelId, userId: { in: ids } },
      select: { userId: true }
    })
  ]);
  const modIds = new Set(mods.map((m) => m.userId));
  const vipIds = new Set(vips.map((m) => m.userId));
  return new Map(
    users.map((u) => [
      u.id,
      u.id === channelId
        ? 'owner'
        : modIds.has(u.id)
          ? 'moderator'
          : u.isAdmin
            ? 'admin'
            : vipIds.has(u.id)
              ? 'vip'
              : 'viewer'
    ])
  );
}

export function invalidateChannel(channelId: string): void {
  settingsCache.delete(channelId);
  standingCache.deletePrefix(`${channelId}:`);
}

export function invalidateUser(channelId: string, userId: string): void {
  standingCache.delete(`${channelId}:${userId}`);
}
