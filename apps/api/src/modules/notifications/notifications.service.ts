import { prisma, Prisma } from '@streamline/database';
import {
  NOTIFICATIONS_CHANNEL,
  mergePreferences,
  type NotificationDTO,
  type NotificationListResponse,
  type NotificationPushEvent,
  type RecordingDTO
} from '@streamline/types';
import { getRedis, redisReady } from '../../lib/redis.js';
import { actionEmail, sendMail } from '../../lib/mailer.js';
import { config } from '../../config/env.js';

const include = { actor: { select: { username: true } } } satisfies Prisma.NotificationInclude;
type Row = Prisma.NotificationGetPayload<{ include: typeof include }>;

const toDTO = (n: Row): NotificationDTO => ({
  id: n.id,
  type: n.type,
  actor: n.actor ? { username: n.actor.username } : null,
  streamId: n.streamId,
  recordingId: n.recordingId,
  title: n.title,
  body: n.body,
  createdAt: n.createdAt.toISOString(),
  read: n.readAt !== null
});

const pushPayload = (n: NotificationDTO): NotificationPushEvent['notification'] => ({
  id: n.id,
  type: n.type,
  actor: n.actor,
  streamId: n.streamId,
  recordingId: n.recordingId,
  title: n.title,
  body: n.body,
  createdAt: n.createdAt
});

/** Push to connected browsers through the realtime service (best effort, chunked). */
async function push(userIds: string[], notification: NotificationPushEvent['notification']) {
  if (userIds.length === 0 || !redisReady()) return;
  for (let i = 0; i < userIds.length; i += 1000) {
    const event: NotificationPushEvent = { userIds: userIds.slice(i, i + 1000), notification };
    await getRedis()
      .publish(NOTIFICATIONS_CHANNEL, JSON.stringify(event))
      .catch(() => undefined);
  }
}

/** Best-effort notification emails (respecting each user's email preferences upstream). */
async function emailMany(
  to: string[],
  subject: string,
  o: { heading: string; body: string; action: string; path: string }
): Promise<void> {
  for (const addr of to.slice(0, 5000)) {
    await sendMail({
      to: addr,
      subject,
      ...actionEmail({
        heading: o.heading,
        body: o.body,
        action: o.action,
        url: `${config.frontendUrl}${o.path}`,
        footer:
          'You get this email because of your notification settings. Change them in Settings → Notifications.'
      })
    }).catch(() => undefined);
  }
}

/** Do not re-notify followers if the same stream went live again within this window. */
const LIVE_DEDUPE_MS = 30 * 60 * 1000;

/** A followed creator went live: notify every follower (PUBLIC streams only). */
export async function onStreamLive(streamId: string): Promise<number> {
  const stream = await prisma.stream.findUnique({
    where: { id: streamId },
    select: {
      id: true,
      userId: true,
      title: true,
      visibility: true,
      user: { select: { username: true } }
    }
  });
  if (!stream || stream.visibility !== 'PUBLIC') return 0;
  const recent = await prisma.notification.findFirst({
    where: { type: 'LIVE', streamId, createdAt: { gt: new Date(Date.now() - LIVE_DEDUPE_MS) } },
    select: { id: true }
  });
  if (recent) return 0;
  // Only followers with this channel's bell on; then each follower's own preferences.
  const rows = await prisma.follow.findMany({
    where: { followingId: stream.userId, notify: true },
    select: { followerId: true, follower: { select: { email: true, preferences: true } } }
  });
  const withPrefs = rows.map((r) => ({ ...r, prefs: mergePreferences(r.follower.preferences) }));
  const followers = withPrefs.filter((r) => r.prefs.notifications.live.inApp);
  const emailTo = withPrefs
    .filter((r) => r.prefs.notifications.live.email)
    .map((r) => r.follower.email);
  if (emailTo.length)
    void emailMany(emailTo, `${stream.user.username} is live: ${stream.title}`, {
      heading: `${stream.user.username} is live`,
      body: stream.title,
      action: 'Watch now',
      path: `/watch/${stream.id}`
    });
  if (followers.length === 0) return 0;
  const createdAt = new Date();
  await prisma.notification.createMany({
    data: followers.map((f) => ({
      userId: f.followerId,
      type: 'LIVE' as const,
      actorId: stream.userId,
      streamId: stream.id,
      title: stream.title,
      createdAt
    }))
  });
  await push(
    followers.map((f) => f.followerId),
    {
      type: 'LIVE',
      actor: { username: stream.user.username },
      streamId: stream.id,
      recordingId: null,
      title: stream.title,
      body: null,
      createdAt: createdAt.toISOString()
    }
  );
  return followers.length;
}

export async function onNewFollower(followerId: string, creatorId: string): Promise<void> {
  const follower = await prisma.user.findUnique({
    where: { id: followerId },
    select: { username: true }
  });
  if (!follower) return;
  const creator = await prisma.user.findUnique({
    where: { id: creatorId },
    select: { email: true, preferences: true }
  });
  const prefs = mergePreferences(creator?.preferences).notifications.newFollower;
  if (prefs.email && creator) {
    void emailMany([creator.email], `${follower.username} started following you`, {
      heading: 'You have a new follower',
      body: `${follower.username} started following your StreamLine channel.`,
      action: 'View their channel',
      path: `/channel/${follower.username}`
    });
  }
  if (!prefs.inApp) return;
  const n = await prisma.notification.create({
    data: { userId: creatorId, type: 'NEW_FOLLOWER', actorId: followerId },
    include
  });
  await push([creatorId], pushPayload(toDTO(n)));
}

export async function onRecordingReady(recording: RecordingDTO): Promise<void> {
  const creator = await prisma.user.findUnique({
    where: { id: recording.creator.id },
    select: { email: true, preferences: true }
  });
  const prefs = mergePreferences(creator?.preferences).notifications.recordingReady;
  if (prefs.email && creator) {
    void emailMany([creator.email], `Your replay “${recording.title}” is ready`, {
      heading: 'Your replay is ready',
      body: `“${recording.title}” is saved in all qualities. You can publish, hide or share it from Creator Studio.`,
      action: 'Open replay',
      path: `/vod/${recording.id}`
    });
  }
  if (!prefs.inApp) return;
  const n = await prisma.notification.create({
    data: {
      userId: recording.creator.id,
      type: 'RECORDING_READY',
      streamId: recording.streamId,
      recordingId: recording.id,
      title: recording.title
    },
    include
  });
  await push([recording.creator.id], pushPayload(toDTO(n)));
}

/** Moderation notices (statement of reasons, unban requests and their outcome). Best effort. */
export async function notifyModeration(input: {
  userId: string;
  type:
    'CHAT_RESTRICTION' | 'CHAT_WARNING' | 'UNBAN_REQUEST' | 'UNBAN_RESOLVED' | 'PLATFORM_ACTION';
  actorId?: string | null;
  streamId?: string | null;
  title: string;
  body?: string | null;
}): Promise<void> {
  try {
    const n = await prisma.notification.create({
      data: {
        userId: input.userId,
        type: input.type,
        actorId: input.actorId ?? null,
        streamId: input.streamId ?? null,
        title: input.title,
        body: input.body ?? null
      },
      include
    });
    await push([input.userId], pushPayload(toDTO(n)));
  } catch {
    // a missing notice must never fail the moderation action itself
  }
}

export class NotificationsService {
  async list(userId: string, limit = 30): Promise<NotificationListResponse> {
    const [rows, unread] = await Promise.all([
      prisma.notification.findMany({
        where: { userId },
        include,
        orderBy: { createdAt: 'desc' },
        take: limit
      }),
      prisma.notification.count({ where: { userId, readAt: null } })
    ]);
    return { notifications: rows.map(toDTO), unread };
  }

  unreadCount(userId: string): Promise<number> {
    return prisma.notification.count({ where: { userId, readAt: null } });
  }

  async markAllRead(userId: string): Promise<number> {
    const res = await prisma.notification.updateMany({
      where: { userId, readAt: null },
      data: { readAt: new Date() }
    });
    return res.count;
  }

  async markRead(userId: string, id: string): Promise<void> {
    await prisma.notification.updateMany({
      where: { id, userId, readAt: null },
      data: { readAt: new Date() }
    });
  }
}

export const notificationsService = new NotificationsService();
