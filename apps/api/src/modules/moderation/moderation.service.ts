import { prisma } from '@streamline/database';
import {
  CHAT_EVENTS_CHANNEL,
  type BanEntry,
  type ChatBusEvent,
  type ChatSettings,
  type ModeratorEntry
} from '@streamline/types';
import type { BanRequestInput, ChatSettingsInput } from '@streamline/validation';
import { getRedis, redisReady } from '../../lib/redis.js';
import { StreamError } from '../streams/streams.service.js';

const DEFAULTS: ChatSettings = { slowModeSeconds: 0, followersOnly: false, blockLinks: false };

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
    select: { id: true, username: true }
  });
  if (!user) throw new StreamError(404, 'USER_NOT_FOUND', 'User not found');
  return user;
}

/** Moderation of the signed-in creator's own channel. */
export class ModerationService {
  async getSettings(channelId: string): Promise<ChatSettings> {
    const row = await prisma.channelChatSettings.findUnique({ where: { channelId } });
    return row
      ? {
          slowModeSeconds: row.slowModeSeconds,
          followersOnly: row.followersOnly,
          blockLinks: row.blockLinks
        }
      : DEFAULTS;
  }

  async updateSettings(channelId: string, input: ChatSettingsInput): Promise<ChatSettings> {
    await prisma.channelChatSettings.upsert({
      where: { channelId },
      create: { channelId, ...input },
      update: input
    });
    await publish({ type: 'settings', channelId });
    return this.getSettings(channelId);
  }

  async listModerators(channelId: string): Promise<ModeratorEntry[]> {
    const rows = await prisma.channelModerator.findMany({
      where: { channelId },
      orderBy: { createdAt: 'asc' },
      select: { createdAt: true, user: { select: { username: true } } }
    });
    return rows.map((r) => ({ username: r.user.username, addedAt: r.createdAt.toISOString() }));
  }

  async addModerator(channelId: string, username: string): Promise<ModeratorEntry[]> {
    const user = await userByName(username);
    if (user.id === channelId) {
      throw new StreamError(400, 'CANNOT_MODERATE_SELF', 'You already own this channel');
    }
    await prisma.channelModerator.upsert({
      where: { channelId_userId: { channelId, userId: user.id } },
      create: { channelId, userId: user.id },
      update: {}
    });
    await publish({ type: 'moderators', channelId });
    return this.listModerators(channelId);
  }

  async removeModerator(channelId: string, username: string): Promise<ModeratorEntry[]> {
    const user = await userByName(username);
    await prisma.channelModerator.deleteMany({ where: { channelId, userId: user.id } });
    await publish({ type: 'moderators', channelId });
    return this.listModerators(channelId);
  }

  /** Active bans and timeouts (expired timeouts are omitted). */
  async listBans(channelId: string): Promise<BanEntry[]> {
    const rows = await prisma.channelBan.findMany({
      where: { channelId, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] },
      orderBy: { createdAt: 'desc' },
      select: {
        expiresAt: true,
        reason: true,
        createdAt: true,
        user: { select: { username: true } }
      }
    });
    return rows.map((r) => ({
      username: r.user.username,
      expiresAt: r.expiresAt?.toISOString() ?? null,
      reason: r.reason,
      createdAt: r.createdAt.toISOString()
    }));
  }

  async ban(channelId: string, input: BanRequestInput): Promise<BanEntry[]> {
    const user = await userByName(input.username);
    if (user.id === channelId) {
      throw new StreamError(400, 'CANNOT_BAN_SELF', 'You cannot ban yourself');
    }
    const expiresAt = input.durationSeconds
      ? new Date(Date.now() + input.durationSeconds * 1000)
      : null;
    await prisma.channelBan.upsert({
      where: { channelId_userId: { channelId, userId: user.id } },
      create: {
        channelId,
        userId: user.id,
        expiresAt,
        reason: input.reason,
        createdById: channelId
      },
      update: { expiresAt, reason: input.reason, createdById: channelId, createdAt: new Date() }
    });
    // Hide their messages in the channel's live chat (realtime removes them from open chats).
    const active = await prisma.stream.findMany({
      where: { userId: channelId, status: { in: ['STARTING', 'LIVE'] } },
      select: { id: true }
    });
    await prisma.chatMessage.updateMany({
      where: { userId: user.id, deletedAt: null, streamId: { in: active.map((s) => s.id) } },
      data: { deletedAt: new Date(), deletedById: channelId }
    });
    await publish({
      type: 'restriction',
      channelId,
      userId: user.id,
      until: expiresAt?.toISOString() ?? null,
      clear: true
    });
    return this.listBans(channelId);
  }

  async unban(channelId: string, username: string): Promise<BanEntry[]> {
    const user = await userByName(username);
    await prisma.channelBan.deleteMany({ where: { channelId, userId: user.id } });
    await publish({ type: 'restriction', channelId, userId: user.id });
    return this.listBans(channelId);
  }
}

export const moderationService = new ModerationService();
