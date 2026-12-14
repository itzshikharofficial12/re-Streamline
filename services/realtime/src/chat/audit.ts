import { prisma, Prisma } from '@streamline/database';
import type { ModActionType, NotificationPushEvent, NotificationType } from '@streamline/types';
import { reportError } from '../monitoring.js';

/** Appends to the channel's moderation log. Never throws (logging must not block moderation). */
export async function logModAction(entry: {
  channelId: string;
  actorId: string | null;
  action: ModActionType;
  targetUserId?: string | null;
  details?: Record<string, unknown>;
}): Promise<void> {
  try {
    await prisma.channelModAction.create({
      data: {
        channelId: entry.channelId,
        actorId: entry.actorId,
        action: entry.action,
        targetUserId: entry.targetUserId ?? null,
        details: (entry.details as Prisma.InputJsonValue | undefined) ?? Prisma.JsonNull
      }
    });
  } catch (err) {
    reportError(err, '[realtime] could not write moderation log');
  }
}

type Deliver = (event: NotificationPushEvent) => void;
let deliver: Deliver = () => undefined;

/** Set by the server: publishes to Redis (all instances) or emits locally. */
export function setNotificationDelivery(fn: Deliver): void {
  deliver = fn;
}

/** Stores a notification for one user and pushes it to their open tabs. Never throws. */
export async function notifyUser(input: {
  userId: string;
  type: NotificationType;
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
      include: { actor: { select: { username: true } } }
    });
    deliver({
      userIds: [input.userId],
      notification: {
        id: n.id,
        type: n.type,
        actor: n.actor ? { username: n.actor.username } : null,
        streamId: n.streamId,
        recordingId: n.recordingId,
        title: n.title,
        body: n.body,
        createdAt: n.createdAt.toISOString()
      }
    });
  } catch (err) {
    reportError(err, '[realtime] could not send notification');
  }
}
