import { prisma, Prisma } from '@streamline/database';
import type { AdminOverview, AdminUser, ReportDTO, StreamDTO } from '@streamline/types';
import { StreamError, streamsService } from '../streams/streams.service.js';
import { reportInclude, toReportDTOs } from '../reports/reports.service.js';

export class AdminService {
  async overview(): Promise<AdminOverview> {
    const weekAgo = new Date(Date.now() - 7 * 86400_000);
    const [users, suspendedUsers, liveStreams, openReports, recordings, signupsLast7Days] =
      await Promise.all([
        prisma.user.count(),
        prisma.user.count({ where: { suspendedAt: { not: null } } }),
        prisma.stream.count({ where: { status: 'LIVE' } }),
        prisma.report.count({ where: { status: 'OPEN' } }),
        prisma.recording.count({ where: { status: 'READY' } }),
        prisma.user.count({ where: { createdAt: { gte: weekAgo } } })
      ]);
    return { users, suspendedUsers, liveStreams, openReports, recordings, signupsLast7Days };
  }

  async reports(status: 'OPEN' | 'RESOLVED' | 'DISMISSED'): Promise<ReportDTO[]> {
    const rows = await prisma.report.findMany({
      where: { status },
      include: reportInclude,
      orderBy: { createdAt: status === 'OPEN' ? 'asc' : 'desc' },
      take: 100
    });
    return toReportDTOs(rows);
  }

  async closeReport(id: string, adminId: string, outcome: 'RESOLVED' | 'DISMISSED'): Promise<void> {
    const res = await prisma.report.updateMany({
      where: { id, status: 'OPEN' },
      data: { status: outcome, resolvedById: adminId, resolvedAt: new Date() }
    });
    if (res.count === 0) throw new StreamError(404, 'NOT_FOUND', 'Open report not found');
  }

  async users(q?: string): Promise<AdminUser[]> {
    const where: Prisma.UserWhereInput = q
      ? {
          OR: [
            { username: { contains: q, mode: 'insensitive' } },
            { email: { contains: q, mode: 'insensitive' } }
          ]
        }
      : {};
    const rows = await prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        username: true,
        email: true,
        role: true,
        emailVerifiedAt: true,
        suspendedAt: true,
        createdAt: true,
        _count: { select: { streams: true } }
      }
    });
    return rows.map((u) => ({
      id: u.id,
      username: u.username,
      email: u.email,
      role: u.role,
      emailVerified: !!u.emailVerifiedAt,
      suspended: !!u.suspendedAt,
      streams: u._count.streams,
      createdAt: u.createdAt.toISOString()
    }));
  }

  /** Suspends an account: no sign-in, sessions revoked, live broadcasts ended. */
  async suspend(adminId: string, userId: string): Promise<void> {
    if (userId === adminId)
      throw new StreamError(400, 'CANNOT_SUSPEND_SELF', 'You cannot suspend yourself');
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new StreamError(404, 'NOT_FOUND', 'User not found');
    if (user.role === 'ADMIN')
      throw new StreamError(400, 'CANNOT_SUSPEND_ADMIN', 'Admins cannot be suspended');
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { suspendedAt: new Date() } }),
      prisma.refreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() }
      })
    ]);
    const live = await prisma.stream.findMany({
      where: { userId, status: { in: ['STARTING', 'LIVE'] } },
      select: { id: true }
    });
    for (const s of live) await streamsService.end(s.id, userId).catch(() => undefined);
  }

  async unsuspend(userId: string): Promise<void> {
    await prisma.user.update({ where: { id: userId }, data: { suspendedAt: null } });
  }

  async liveStreams(): Promise<StreamDTO[]> {
    return streamsService.listAllLive();
  }

  endStream(id: string): Promise<StreamDTO> {
    return streamsService.forceEnd(id);
  }
}

export const adminService = new AdminService();
