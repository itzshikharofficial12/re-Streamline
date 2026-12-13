import { prisma, Prisma } from '@streamline/database';
import type { ReportDTO } from '@streamline/types';
import type { CreateReportInput } from '@streamline/validation';
import { StreamError } from '../streams/streams.service.js';

export const reportInclude = {
  reporter: { select: { username: true } },
  targetUser: { select: { id: true, username: true, suspendedAt: true } }
} satisfies Prisma.ReportInclude;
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
      suspended: !!r.targetUser.suspendedAt
    },
    stream: r.streamId ? (streams.get(r.streamId) ?? null) : null,
    messageId: r.messageId,
    createdAt: r.createdAt.toISOString()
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
    return prisma.report.create({
      data: {
        reporterId,
        targetUserId,
        targetType: input.targetType,
        streamId,
        messageId: input.messageId ?? null,
        excerpt,
        reason: input.reason,
        details: input.details || null
      },
      select: { id: true }
    });
  }
}

export const reportsService = new ReportsService();
