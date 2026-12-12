import { prisma } from '@streamline/database';
import type { ChatRole, ChatSettings } from '@streamline/types';
import { TtlCache } from '../cache.js';
import { config } from '../config.js';
import type { SocketUser } from '../auth.js';

export const DEFAULT_SETTINGS: ChatSettings = {
  slowModeSeconds: 0,
  followersOnly: false,
  blockLinks: false
};

export interface Standing {
  role: ChatRole;
  /** Active ban/timeout; until null = permanent. */
  restriction: { until: Date | null } | null;
  isFollower: boolean;
}

const settingsCache = new TtlCache<ChatSettings>(config.chat.cacheTtlMs);
const standingCache = new TtlCache<Standing>(config.chat.cacheTtlMs);

export const canModerate = (role: ChatRole | null) =>
  role === 'owner' || role === 'moderator' || role === 'admin';

/** Moderators cannot act on the owner, admins or other moderators; owners can act on anyone but themselves. */
export function canActOn(actor: ChatRole, target: ChatRole): boolean {
  if (target === 'owner') return false;
  if (actor === 'owner') return true;
  if (actor === 'admin') return target === 'viewer' || target === 'moderator';
  if (actor === 'moderator') return target === 'viewer';
  return false;
}

export async function getSettings(channelId: string): Promise<ChatSettings> {
  const cached = settingsCache.get(channelId);
  if (cached) return cached;
  const row = await prisma.channelChatSettings.findUnique({ where: { channelId } });
  const settings = row
    ? {
        slowModeSeconds: row.slowModeSeconds,
        followersOnly: row.followersOnly,
        blockLinks: row.blockLinks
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

  const [moderator, ban, follow] = await Promise.all([
    prisma.channelModerator.findUnique({
      where: { channelId_userId: { channelId, userId: user.id } }
    }),
    prisma.channelBan.findUnique({ where: { channelId_userId: { channelId, userId: user.id } } }),
    prisma.follow.findUnique({
      where: { followerId_followingId: { followerId: user.id, followingId: channelId } }
    })
  ]);
  const role: ChatRole =
    user.id === channelId ? 'owner' : moderator ? 'moderator' : user.isAdmin ? 'admin' : 'viewer';
  const active = ban && (ban.expiresAt === null || ban.expiresAt > new Date());
  const standing: Standing = {
    role,
    restriction: active ? { until: ban.expiresAt } : null,
    isFollower: !!follow
  };
  standingCache.set(key, standing);
  return standing;
}

/** Roles of several users in one channel (for message badges in history). */
export async function rolesFor(
  channelId: string,
  users: { id: string; isAdmin: boolean }[]
): Promise<Map<string, ChatRole>> {
  const mods = await prisma.channelModerator.findMany({
    where: { channelId, userId: { in: users.map((u) => u.id) } },
    select: { userId: true }
  });
  const modIds = new Set(mods.map((m) => m.userId));
  return new Map(
    users.map((u) => [
      u.id,
      u.id === channelId ? 'owner' : modIds.has(u.id) ? 'moderator' : u.isAdmin ? 'admin' : 'viewer'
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
