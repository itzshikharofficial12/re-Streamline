import { prisma, Prisma } from '@streamline/database';
import { errMessage, logger } from './monitoring.js';

export interface Actor {
  id: string;
  username: string;
}

/**
 * Appends an admin-console action to the audit log. Best-effort: a failed write is logged
 * but never blocks the action itself.
 */
export async function audit(
  actor: Actor,
  action: string,
  target: { type: string; id?: string | null; label?: string | null },
  details?: Record<string, unknown>
): Promise<void> {
  try {
    await prisma.auditLog.create({
      data: {
        actorId: actor.id,
        actorName: actor.username,
        action,
        targetType: target.type,
        targetId: target.id ?? null,
        targetLabel: target.label ?? null,
        details: (details as Prisma.InputJsonValue) ?? Prisma.JsonNull
      }
    });
  } catch (err) {
    logger.warn({ err: errMessage(err), action }, 'audit log write failed');
  }
}
