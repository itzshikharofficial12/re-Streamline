import { prisma, Prisma } from '@streamline/database';
import type { ReportDTO, ReportPriority } from '@streamline/types';
import { isSuspended } from '../../lib/platform.js';
import type { CreateReportInput } from '@streamline/validation';
import { StreamError } from '../streams/streams.service.js';

export const reportInclude = {
  reporter: { select: { username: true } },
  targetUser: { select: { id: true, username: true, suspendedAt: true, suspendedUntil: true } },
  assignedTo: { select: { username: true } }
} satisfies Prisma.ReportInclude;

/** Starting priority by reason: risk to people first. */
const REASON_PRIORITY: Record<string, ReportPriority> = {
  self_harm: 'URGENT',
  violence: 'HIGH',
  hate: 'HIGH',
  sexual: 'HIGH',
  harassment: 'NORMAL',
  spam: 'LOW',
  other: 'NORMAL'
};
const RANK: ReportPriority[] = ['LOW', 'NORMAL', 'HIGH', 'URGENT'];
const bump = (p: ReportPriority, by = 1): ReportPriority =>
  RANK[Math.min(RANK.length - 1, RANK.indexOf(p) + by)];
type Row = Prisma.ReportGetPayload<{ include: typeof reportInclude }>;

export async function toReportDTOs(rows: Row[]): Promise<ReportDTO[]> {
  const streamIds = [...new Set(rows.map((r) => r.streamId).filter((id): id is string => !!id))];
  const streams = new Map(
    (
      await prisma.stream.findMany({
        where: { id: { in: streamIds } },
        select: { id: true, title: true, status: true }
      })
    ).map((s) => [s.id, s])
  );
  const targetIds = [...new Set(rows.map((r) => r.targetUserId))];
  const open = new Map(
    (
      await prisma.report.groupBy({
        by: ['targetUserId'],
        where: { targetUserId: { in: targetIds }, status: 'OPEN' },
        _count: { _all: true }
      })
    ).map((g) => [g.targetUserId, g._count._all])
  );
  const resolverIds = [...new Set(rows.map((r) => r.resolvedById).filter((x): x is string => !!x))];
  const resolvers = new Map(
    (
      await prisma.user.findMany({
        where: { id: { in: resolverIds } },
        select: { id: true, username: true }
      })
    ).map((u) => [u.id, u.username])
  );
  return rows.map((r) => ({
    id: r.id,
    targetType: r.targetType,
    reason: r.reason,
    details: r.details,
    excerpt: r.excerpt,
    status: r.status,
    reporter: { username: r.reporter.username },
    targetUser: {
      id: r.targetUser.id,
      username: r.targetUser.username,
      suspended: isSuspended(r.targetUser)
    },
    stream: r.streamId ? (streams.get(r.streamId) ?? null) : null,
    messageId: r.messageId,
    createdAt: r.createdAt.toISOString(),
    priority: r.priority,
    assignedTo: r.assignedTo?.username ?? null,
    resolution: r.resolution,
    resolvedBy: r.resolvedById ? (resolvers.get(r.resolvedById) ?? null) : null,
    resolvedAt: r.resolvedAt?.toISOString() ?? null,
    openOnTarget: open.get(r.targetUserId) ?? 0
  }));
}

export class ReportsService {
  /** Files a report. Repeating an identical open report returns the existing one. */
  async create(reporterId: string, input: CreateReportInput): Promise<{ id: string }> {
    let targetUserId: string;
    let streamId: string | null = null;
    let excerpt: string | null = null;

    if (input.targetType === 'STREAM') {
      const stream = await prisma.stream.findUnique({
        where: { id: input.streamId! },
        select: { id: true, userId: true, title: true }
      });
      if (!stream) throw new StreamError(404, 'NOT_FOUND', 'Stream not found');
      targetUserId = stream.userId;
      streamId = stream.id;
      excerpt = stream.title;
    } else if (input.targetType === 'MESSAGE') {
      const msg = await prisma.chatMessage.findUnique({
        where: { id: input.messageId! },
        select: { userId: true, streamId: true, body: true }
      });
      if (!msg)
        throw new StreamError(
          404,
          'NOT_FOUND',
          'Message not found (it may not be saved yet — try again in a moment)'
        );
      targetUserId = msg.userId;
      streamId = msg.streamId;
      excerpt = msg.body.slice(0, 500);
    } else {
      const user = await prisma.user.findUnique({
        where: { username: input.username! },
        select: { id: true }
      });
      if (!user) throw new StreamError(404, 'NOT_FOUND', 'User not found');
      targetUserId = user.id;
    }
    if (targetUserId === reporterId)
      throw new StreamError(400, 'CANNOT_REPORT_SELF', 'You cannot report yourself');

    const existing = await prisma.report.findFirst({
      where: {
        reporterId,
        targetUserId,
        targetType: input.targetType,
        status: 'OPEN',
        streamId,
        messageId: input.messageId ?? null
      },
      select: { id: true }
    });
    if (existing) return existing;
    // Several people reporting the same account raises the priority of all its open reports.
    const openOnTarget = await prisma.report.count({ where: { targetUserId, status: 'OPEN' } });
    let priority = REASON_PRIORITY[input.reason] ?? 'NORMAL';
    if (openOnTarget >= 2) priority = bump(priority);
    if (openOnTarget >= 2) {
      await prisma.report.updateMany({
        where: { targetUserId, status: 'OPEN', priority: { in: ['LOW', 'NORMAL'] } },
        data: { priority: 'HIGH' }
      });
    }
    return prisma.report.create({
      data: {
        reporterId,
        targetUserId,
        targetType: input.targetType,
        streamId,
        messageId: input.messageId ?? null,
        excerpt,
        reason: input.reason,
        details: input.details || null,
        priority
      },
      select: { id: true }
    });
  }
}

export const reportsService = new ReportsService();
