import { prisma, Prisma } from '@streamline/database';
import {
  CHAT_EVENTS_CHANNEL,
  PLATFORM_REASON_LABELS,
  platformActionNotice,
  type AccountAppealDTO,
  type AdminAuditEntryLite,
  type AdminCategoryDTO,
  type AdminDashboard,
  type AdminOverview,
  type AdminUser,
  type AdminUserDetail,
  type AdminUserPage,
  type AuditEntryDTO,
  type AuditPage,
  type PlatformReasonCategory,
  type PlatformSettingsDTO,
  type ReportDTO,
  type ReportPage,
  type ReportPriority,
  type StaffListResponse,
  type StaffRole,
  type StreamDTO,
  type UserRole
} from '@streamline/types';
import type {
  CategoryInput,
  EndStreamInput,
  PlatformSettingsInput,
  SuspendInput
} from '@streamline/validation';
import {
  getPlatformSettings,
  invalidatePlatformSettings,
  isSuspended,
  toPlatformStatus
} from '../../lib/platform.js';
import { getRedis, redisReady } from '../../lib/redis.js';
import { notifyModeration } from '../notifications/notifications.service.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface ReportListQuery {
  status: 'OPEN' | 'RESOLVED' | 'DISMISSED';
  type?: 'STREAM' | 'MESSAGE' | 'USER';
  reason?: string;
  priority?: ReportPriority;
  assigned?: 'me' | 'unassigned';
  target?: string;
  sort: 'priority' | 'oldest' | 'newest';
  page: number;
}

export interface AdminUsersQuery {
  q?: string;
  status: 'all' | 'active' | 'suspended' | 'unverified' | 'staff' | 'reported' | 'live';
  sort: 'newest' | 'oldest' | 'reports' | 'followers' | 'streams';
  page: number;
}

const userSelect = {
  id: true,
  username: true,
  email: true,
  displayName: true,
  avatarKey: true,
  role: true,
  emailVerifiedAt: true,
  suspendedAt: true,
  suspendedUntil: true,
  createdAt: true,
  _count: { select: { streams: true, followers: true } },
  streams: { where: { status: { in: ['LIVE', 'STARTING'] } }, select: { id: true }, take: 1 }
} satisfies Prisma.UserSelect;
type UserRow = Prisma.UserGetPayload<{ select: typeof userSelect }>;

const liteAudit = (r: {
  id: string;
  actorName: string;
  action: string;
  details: Prisma.JsonValue;
  createdAt: Date;
}): AdminAuditEntryLite => ({
  id: r.id,
  actorName: r.actorName,
  action: r.action,
  details: (r.details as Record<string, unknown> | null) ?? null,
  createdAt: r.createdAt.toISOString()
});
import { audit, type Actor } from '../../lib/audit.js';
import { config } from '../../config/env.js';
import { actionEmail, sendMail } from '../../lib/mailer.js';
import { imageUrl } from '../../lib/user.js';
import { StreamError, streamsService } from '../streams/streams.service.js';
import { reportInclude, toReportDTOs } from '../reports/reports.service.js';

const slugify = (name: string) =>
  name
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);

export class AdminService {
  /* ---------------- dashboard ---------------- */

  async dashboard(): Promise<AdminDashboard> {
    const now = Date.now();
    const since30 = new Date(now - 30 * 86400_000);
    const [
      users,
      creators,
      suspended,
      recordings,
      streamsAllTime,
      live,
      openByPriority,
      unassigned,
      oldest,
      pendingAppeals,
      pendingChannelAppeals,
      reasons,
      recent,
      settings
    ] = await Promise.all([
      prisma.user.count(),
      prisma.user.count({ where: { streams: { some: { startedAt: { not: null } } } } }),
      prisma.user.count({
        where: {
          suspendedAt: { not: null },
          OR: [{ suspendedUntil: null }, { suspendedUntil: { gt: new Date() } }]
        }
      }),
      prisma.recording.count({ where: { status: 'READY' } }),
      prisma.stream.count({ where: { startedAt: { not: null } } }),
      streamsService.listAllLive(),
      prisma.report.groupBy({
        by: ['priority'],
        where: { status: 'OPEN' },
        _count: { _all: true }
      }),
      prisma.report.count({ where: { status: 'OPEN', assignedToId: null } }),
      prisma.report.findFirst({
        where: { status: 'OPEN' },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true }
      }),
      prisma.accountAppeal.count({ where: { status: 'PENDING' } }),
      prisma.channelUnbanRequest.count({ where: { status: 'PENDING' } }),
      prisma.report.groupBy({
        by: ['reason'],
        where: { createdAt: { gte: since30 } },
        _count: { _all: true },
        orderBy: { _count: { reason: 'desc' } },
        take: 6
      }),
      prisma.auditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 8 }),
      getPlatformSettings()
    ]);
    const byPriority = (p: string) =>
      openByPriority.find((x) => x.priority === p)?._count._all ?? 0;

    type Row = { day: Date; n: bigint };
    const daily = async (
      table: 'users' | 'streams' | 'reports' | 'chat_messages',
      column: string
    ) =>
      prisma.$queryRawUnsafe<Row[]>(
        `SELECT date_trunc('day', "${column}") AS day, count(*)::bigint AS n FROM "${table}"
         WHERE "${column}" >= $1 GROUP BY 1`,
        since30
      );
    const [signups, streams, reports, messages] = await Promise.all([
      daily('users', 'created_at'),
      daily('streams', 'started_at'),
      daily('reports', 'created_at'),
      daily('chat_messages', 'created_at')
    ]);
    const key = (d: Date) => d.toISOString().slice(0, 10);
    const toMap = (rows: Row[]) => new Map(rows.map((r) => [key(new Date(r.day)), Number(r.n)]));
    const [mS, mT, mR, mM] = [toMap(signups), toMap(streams), toMap(reports), toMap(messages)];
    const series: AdminDashboard['series'] = [];
    for (let i = 29; i >= 0; i--) {
      const d = key(new Date(now - i * 86400_000));
      series.push({
        date: d,
        signups: mS.get(d) ?? 0,
        streams: mT.get(d) ?? 0,
        reports: mR.get(d) ?? 0,
        messages: mM.get(d) ?? 0
      });
    }
    const sum = (k: 'signups' | 'streams' | 'reports', from: number, to: number) =>
      series.slice(from, to).reduce((a, x) => a + x[k], 0);
    const delta = (k: 'signups' | 'streams' | 'reports'): [number, number] => [
      sum(k, 23, 30),
      sum(k, 16, 23)
    ];

    return {
      totals: { users, creators, suspended, recordings, streamsAllTime },
      live: {
        streams: live.length,
        viewers: live.reduce((a, s) => a + (s.viewerCount ?? 0), 0),
        top: [...live]
          .sort((a, b) => (b.viewerCount ?? 0) - (a.viewerCount ?? 0))
          .slice(0, 5)
          .map((s) => ({
            id: s.id,
            title: s.title,
            creator: s.creator.username,
            viewers: s.viewerCount ?? 0
          }))
      },
      queue: {
        openReports: openByPriority.reduce((a, x) => a + x._count._all, 0),
        urgent: byPriority('URGENT'),
        high: byPriority('HIGH'),
        unassigned,
        oldestOpenAt: oldest?.createdAt.toISOString() ?? null,
        pendingAppeals,
        pendingChannelAppeals
      },
      series,
      deltas: { signups: delta('signups'), streams: delta('streams'), reports: delta('reports') },
      topReasons: reasons.map((r) => ({ reason: r.reason, count: r._count._all })),
      health: await this.health(),
      recentActivity: recent.map(liteAudit),
      settings: {
        signupsEnabled: settings.signupsEnabled,
        maintenanceMode: settings.maintenanceMode,
        announcement: !!toPlatformStatus(settings).announcement
      }
    };
  }

  private async health(): Promise<AdminDashboard['health']> {
    const t0 = Date.now();
    let dbOk = true;
    try {
      await prisma.$queryRaw`SELECT 1`;
    } catch {
      dbOk = false;
    }
    const dbMs = Date.now() - t0;
    let redis: { ok: boolean; ms: number | null } = { ok: false, ms: null };
    if (redisReady()) {
      const t1 = Date.now();
      try {
        await getRedis().ping();
        redis = { ok: true, ms: Date.now() - t1 };
      } catch {
        redis = { ok: false, ms: null };
      }
    }
    let realtime: { ok: boolean; ms: number | null } = { ok: false, ms: null };
    const t2 = Date.now();
    try {
      const r = await fetch(
        `${process.env.REALTIME_INTERNAL_URL || 'http://localhost:4002'}/health`,
        {
          signal: AbortSignal.timeout(1500)
        }
      );
      realtime = { ok: r.ok, ms: Date.now() - t2 };
    } catch {
      realtime = { ok: false, ms: null };
    }
    return {
      database: { ok: dbOk, ms: dbMs },
      redis,
      realtime,
      api: {
        uptimeSeconds: Math.round(process.uptime()),
        version: '0.0.1',
        environment: process.env.NODE_ENV || 'development'
      }
    };
  }

  /** Kept for the old overview cards (and tests). */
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

  /* ---------------- reports queue ---------------- */

  async reportPage(q: ReportListQuery, actorId: string): Promise<ReportPage> {
    const where: Prisma.ReportWhereInput = {
      status: q.status,
      ...(q.type ? { targetType: q.type } : {}),
      ...(q.reason ? { reason: q.reason } : {}),
      ...(q.priority ? { priority: q.priority } : {}),
      ...(q.assigned === 'me' ? { assignedToId: actorId } : {}),
      ...(q.assigned === 'unassigned' ? { assignedToId: null } : {}),
      ...(q.target ? { targetUserId: q.target } : {})
    };
    const orderBy: Prisma.ReportOrderByWithRelationInput[] =
      q.sort === 'newest'
        ? [{ createdAt: 'desc' }]
        : q.sort === 'oldest'
          ? [{ createdAt: 'asc' }]
          : q.status === 'OPEN'
            ? [{ priority: 'desc' }, { createdAt: 'asc' }]
            : [{ resolvedAt: 'desc' }];
    const PAGE = 25;
    const [rows, total, statusCounts, mine, urgent] = await Promise.all([
      prisma.report.findMany({
        where,
        include: reportInclude,
        orderBy,
        skip: (q.page - 1) * PAGE,
        take: PAGE
      }),
      prisma.report.count({ where }),
      prisma.report.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.report.count({ where: { status: 'OPEN', assignedToId: actorId } }),
      prisma.report.count({ where: { status: 'OPEN', priority: 'URGENT' } })
    ]);
    const c = (s: string) => statusCounts.find((x) => x.status === s)?._count._all ?? 0;
    return {
      reports: await toReportDTOs(rows),
      total,
      counts: { OPEN: c('OPEN'), RESOLVED: c('RESOLVED'), DISMISSED: c('DISMISSED'), mine, urgent }
    };
  }

  /** Kept for compatibility: first page of a status. */
  async reports(status: 'OPEN' | 'RESOLVED' | 'DISMISSED'): Promise<ReportDTO[]> {
    const rows = await prisma.report.findMany({
      where: { status },
      include: reportInclude,
      orderBy: { createdAt: status === 'OPEN' ? 'asc' : 'desc' },
      take: 100
    });
    return toReportDTOs(rows);
  }

  async closeReport(
    id: string,
    actor: Actor,
    outcome: 'RESOLVED' | 'DISMISSED',
    resolution?: string
  ): Promise<void> {
    const res = await prisma.report.updateMany({
      where: { id, status: 'OPEN' },
      data: {
        status: outcome,
        resolvedById: actor.id,
        resolvedAt: new Date(),
        resolution: resolution || null
      }
    });
    if (res.count === 0) throw new StreamError(404, 'NOT_FOUND', 'Open report not found');
    await audit(
      actor,
      outcome === 'RESOLVED' ? 'report.resolve' : 'report.dismiss',
      {
        type: 'report',
        id
      },
      resolution ? { resolution } : undefined
    );
  }

  async bulkClose(
    actor: Actor,
    ids: string[],
    action: 'resolve' | 'dismiss',
    resolution?: string
  ): Promise<{ updated: number }> {
    const outcome = action === 'resolve' ? 'RESOLVED' : 'DISMISSED';
    const res = await prisma.report.updateMany({
      where: { id: { in: ids }, status: 'OPEN' },
      data: {
        status: outcome,
        resolvedById: actor.id,
        resolvedAt: new Date(),
        resolution: resolution || null
      }
    });
    await audit(
      actor,
      `report.bulk_${action}`,
      { type: 'report', label: `${res.count} reports` },
      {
        ids,
        resolution: resolution || null
      }
    );
    return { updated: res.count };
  }

  async assignReport(actor: Actor, id: string, toMe: boolean): Promise<void> {
    const res = await prisma.report.updateMany({
      where: { id, status: 'OPEN' },
      data: { assignedToId: toMe ? actor.id : null }
    });
    if (res.count === 0) throw new StreamError(404, 'NOT_FOUND', 'Open report not found');
  }

  async setReportPriority(actor: Actor, id: string, priority: ReportPriority): Promise<void> {
    const res = await prisma.report.updateMany({ where: { id }, data: { priority } });
    if (res.count === 0) throw new StreamError(404, 'NOT_FOUND', 'Report not found');
    await audit(actor, 'report.priority', { type: 'report', id }, { priority });
  }

  /** Removes a chat message platform-wide (e.g. from a report). */
  async deleteMessage(actor: Actor, messageId: string): Promise<void> {
    const msg = await prisma.chatMessage.findUnique({
      where: { id: messageId },
      select: {
        id: true,
        streamId: true,
        body: true,
        deletedAt: true,
        user: { select: { username: true } }
      }
    });
    if (!msg) throw new StreamError(404, 'NOT_FOUND', 'Message not found');
    if (!msg.deletedAt) {
      await prisma.chatMessage.update({
        where: { id: messageId },
        data: { deletedAt: new Date(), deletedById: actor.id }
      });
    }
    if (redisReady()) {
      await getRedis()
        .publish(
          CHAT_EVENTS_CHANNEL,
          JSON.stringify({ type: 'message-deleted', streamId: msg.streamId, messageId })
        )
        .catch(() => undefined);
    }
    await audit(
      actor,
      'message.delete',
      { type: 'message', id: messageId, label: msg.user.username },
      {
        excerpt: msg.body.slice(0, 200)
      }
    );
  }

  /* ---------------- users ---------------- */

  async userPage(q: AdminUsersQuery): Promise<AdminUserPage> {
    const PAGE = 25;
    const now = new Date();
    const and: Prisma.UserWhereInput[] = [];
    if (q.q) {
      and.push({
        OR: [
          { username: { contains: q.q, mode: 'insensitive' } },
          { email: { contains: q.q, mode: 'insensitive' } },
          { displayName: { contains: q.q, mode: 'insensitive' } },
          ...(UUID_RE.test(q.q) ? [{ id: q.q }] : [])
        ]
      });
    }
    const suspendedWhere: Prisma.UserWhereInput = {
      suspendedAt: { not: null },
      OR: [{ suspendedUntil: null }, { suspendedUntil: { gt: now } }]
    };
    if (q.status === 'suspended') and.push(suspendedWhere);
    if (q.status === 'active') and.push({ NOT: suspendedWhere });
    if (q.status === 'unverified') and.push({ emailVerifiedAt: null });
    if (q.status === 'staff') and.push({ role: { in: ['ADMIN', 'SUPER_ADMIN'] } });
    if (q.status === 'reported') and.push({ reportsAgainst: { some: { status: 'OPEN' } } });
    if (q.status === 'live')
      and.push({ streams: { some: { status: { in: ['LIVE', 'STARTING'] } } } });
    const where: Prisma.UserWhereInput = and.length ? { AND: and } : {};
    const orderBy: Prisma.UserOrderByWithRelationInput =
      q.sort === 'oldest'
        ? { createdAt: 'asc' }
        : q.sort === 'reports'
          ? { reportsAgainst: { _count: 'desc' } }
          : q.sort === 'followers'
            ? { followers: { _count: 'desc' } }
            : q.sort === 'streams'
              ? { streams: { _count: 'desc' } }
              : { createdAt: 'desc' };
    const [rows, total] = await Promise.all([
      prisma.user.findMany({
        where,
        orderBy,
        skip: (q.page - 1) * PAGE,
        take: PAGE,
        select: userSelect
      }),
      prisma.user.count({ where })
    ]);
    return { users: await this.toAdminUsers(rows), total, page: q.page, pageSize: PAGE };
  }

  /** Kept for compatibility (first page of a search). */
  async users(q?: string): Promise<AdminUser[]> {
    return (await this.userPage({ q, status: 'all', sort: 'newest', page: 1 })).users;
  }

  private async toAdminUsers(rows: UserRow[]): Promise<AdminUser[]> {
    const ids = rows.map((r) => r.id);
    const [reports, sessions] = await Promise.all([
      prisma.report.groupBy({
        by: ['targetUserId'],
        where: { targetUserId: { in: ids }, status: 'OPEN' },
        _count: { _all: true }
      }),
      prisma.refreshSession.groupBy({
        by: ['userId'],
        where: { userId: { in: ids } },
        _max: { lastUsedAt: true, createdAt: true }
      })
    ]);
    const rep = new Map(reports.map((r) => [r.targetUserId, r._count._all]));
    const seen = new Map(
      sessions.map((s) => [s.userId, s._max.lastUsedAt ?? s._max.createdAt ?? null])
    );
    return rows.map((u) => ({
      id: u.id,
      username: u.username,
      email: u.email,
      displayName: u.displayName,
      avatarUrl: imageUrl(u.avatarKey),
      role: u.role,
      emailVerified: !!u.emailVerifiedAt,
      suspended: isSuspended(u),
      suspendedUntil: isSuspended(u) ? (u.suspendedUntil?.toISOString() ?? null) : null,
      streams: u._count.streams,
      followers: u._count.followers,
      openReports: rep.get(u.id) ?? 0,
      live: u.streams.length > 0,
      lastActiveAt: seen.get(u.id)?.toISOString() ?? null,
      createdAt: u.createdAt.toISOString()
    }));
  }

  async userDetail(id: string): Promise<AdminUserDetail> {
    const u = await prisma.user.findUnique({
      where: { id },
      select: {
        ...userSelect,
        bio: true,
        termsAcceptedAt: true,
        suspensionCategory: true,
        suspensionReason: true,
        suspendedById: true
      }
    });
    if (!u) throw new StreamError(404, 'NOT_FOUND', 'User not found');
    const [base] = await this.toAdminUsers([u]);
    const [
      sessions,
      recordings,
      following,
      messages,
      filed,
      bans,
      timeouts,
      recentStreams,
      reportRows,
      appeals,
      history,
      by
    ] = await Promise.all([
      prisma.refreshSession.count({
        where: { userId: id, revokedAt: null, expiresAt: { gt: new Date() } }
      }),
      prisma.recording.count({ where: { userId: id } }),
      prisma.follow.count({ where: { followerId: id } }),
      prisma.chatMessage.count({ where: { userId: id } }),
      prisma.report.count({ where: { reporterId: id } }),
      prisma.channelBan.count({ where: { userId: id, expiresAt: null } }),
      prisma.channelBan.count({ where: { userId: id, expiresAt: { gt: new Date() } } }),
      prisma.stream.findMany({
        where: { userId: id },
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: { id: true, title: true, status: true, createdAt: true }
      }),
      prisma.report.findMany({
        where: { targetUserId: id },
        include: reportInclude,
        orderBy: { createdAt: 'desc' },
        take: 30
      }),
      this.appealRows({ userId: id }),
      prisma.auditLog.findMany({
        where: { targetId: id },
        orderBy: { createdAt: 'desc' },
        take: 40
      }),
      u.suspendedById
        ? prisma.user.findUnique({ where: { id: u.suspendedById }, select: { username: true } })
        : null
    ]);
    const reportsAgainst = await prisma.report.count({ where: { targetUserId: id } });
    const live = recentStreams.find((s) => s.status === 'LIVE' || s.status === 'STARTING');
    return {
      ...base,
      bio: u.bio,
      termsAcceptedAt: u.termsAcceptedAt?.toISOString() ?? null,
      suspension:
        isSuspended(u) && u.suspendedAt
          ? {
              at: u.suspendedAt.toISOString(),
              until: u.suspendedUntil?.toISOString() ?? null,
              category: (u.suspensionCategory as PlatformReasonCategory | null) ?? null,
              reason: u.suspensionReason,
              by: by?.username ?? null
            }
          : null,
      activeSessions: sessions,
      stats: {
        streams: u._count.streams,
        recordings,
        followers: u._count.followers,
        following,
        messages,
        reportsAgainst,
        reportsFiled: filed,
        channelBans: bans,
        channelTimeouts: timeouts
      },
      liveStream: live ? { id: live.id, title: live.title } : null,
      recentStreams: recentStreams.map((s) => ({ ...s, createdAt: s.createdAt.toISOString() })),
      reports: await toReportDTOs(reportRows),
      appeals,
      history: history.map(liteAudit)
    };
  }

  /** Suspends an account with a stated reason (optionally for a limited time). */
  async suspend(
    actor: Actor,
    userId: string,
    input: SuspendInput = { category: 'other' }
  ): Promise<void> {
    if (userId === actor.id)
      throw new StreamError(400, 'CANNOT_SUSPEND_SELF', 'You cannot suspend yourself');
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new StreamError(404, 'NOT_FOUND', 'User not found');
    if (user.role !== 'USER')
      throw new StreamError(
        400,
        'CANNOT_SUSPEND_ADMIN',
        'Staff cannot be suspended. Remove their staff role first.'
      );
    const until = input.durationHours
      ? new Date(Date.now() + input.durationHours * 3600_000)
      : null;
    await prisma.$transaction([
      prisma.user.update({
        where: { id: userId },
        data: {
          suspendedAt: new Date(),
          suspendedUntil: until,
          suspensionCategory: input.category,
          suspensionReason: input.reason || null,
          suspendedById: actor.id
        }
      }),
      prisma.refreshSession.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() }
      })
    ]);
    // Chat sockets authenticate once, at connect: disconnect the user's open ones now.
    if (redisReady()) {
      await getRedis()
        .publish(CHAT_EVENTS_CHANNEL, JSON.stringify({ type: 'user-suspended', userId }))
        .catch(() => undefined);
    }
    const live = await prisma.stream.findMany({
      where: { userId, status: { in: ['STARTING', 'LIVE'] } },
      select: { id: true }
    });
    for (const s of live) await streamsService.end(s.id, userId).catch(() => undefined);
    if (input.resolveReportIds?.length) {
      await prisma.report.updateMany({
        where: { id: { in: input.resolveReportIds }, status: 'OPEN' },
        data: {
          status: 'RESOLVED',
          resolvedById: actor.id,
          resolvedAt: new Date(),
          resolution: `Account suspended (${PLATFORM_REASON_LABELS[input.category]})`
        }
      });
    }
    await audit(
      actor,
      'user.suspend',
      { type: 'user', id: userId, label: user.username },
      {
        category: input.category,
        reason: input.reason || null,
        until: until?.toISOString() ?? null,
        resolvedReports: input.resolveReportIds?.length ?? 0
      }
    );
    await this.tell(
      user,
      platformActionNotice({
        kind: 'suspension',
        category: input.category,
        reason: input.reason,
        until: until?.toISOString() ?? null
      }),
      '/login'
    );
  }

  async unsuspend(actor: Actor, userId: string): Promise<void> {
    const user = await prisma.user.update({
      where: { id: userId },
      data: {
        suspendedAt: null,
        suspendedUntil: null,
        suspensionCategory: null,
        suspensionReason: null,
        suspendedById: null
      }
    });
    await audit(actor, 'user.unsuspend', { type: 'user', id: userId, label: user.username });
    await this.tell(user, platformActionNotice({ kind: 'unsuspend' }), '/login');
  }

  async revokeSessions(actor: Actor, userId: string): Promise<{ revoked: number }> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { username: true }
    });
    if (!user) throw new StreamError(404, 'NOT_FOUND', 'User not found');
    const res = await prisma.refreshSession.updateMany({
      where: { userId, revokedAt: null },
      data: { revokedAt: new Date() }
    });
    await audit(
      actor,
      'user.sessions_revoke',
      { type: 'user', id: userId, label: user.username },
      {
        revoked: res.count
      }
    );
    return { revoked: res.count };
  }

  async verifyEmail(actor: Actor, userId: string): Promise<void> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new StreamError(404, 'NOT_FOUND', 'User not found');
    if (user.emailVerifiedAt) return;
    await prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
    await audit(actor, 'user.verify_email', { type: 'user', id: userId, label: user.username });
  }

  /** Email + in-app notice for a platform action (best effort). */
  private async tell(
    user: { id: string; email: string },
    notice: { title: string; body: string },
    path: string,
    streamId?: string
  ): Promise<void> {
    await notifyModeration({
      userId: user.id,
      type: 'PLATFORM_ACTION',
      streamId: streamId ?? null,
      title: notice.title,
      body: notice.body
    });
    await sendMail({
      to: user.email,
      subject: notice.title,
      ...actionEmail({
        heading: notice.title,
        body: notice.body,
        action: 'Open StreamLine',
        url: `${config.frontendUrl}${path}`,
        footer: 'You are receiving this because of an action on your StreamLine account.'
      })
    }).catch(() => undefined);
  }

  async liveStreams(): Promise<StreamDTO[]> {
    return streamsService.listAllLive();
  }

  async endStream(
    actor: Actor,
    id: string,
    input: EndStreamInput = { category: 'other' }
  ): Promise<StreamDTO> {
    const stream = await streamsService.forceEnd(id);
    await audit(
      actor,
      'stream.end',
      { type: 'stream', id, label: stream.title },
      {
        creator: stream.creator.username,
        category: input.category,
        reason: input.reason || null
      }
    );
    const owner = await prisma.user.findUnique({
      where: { id: stream.creator.id },
      select: { id: true, email: true }
    });
    if (owner) {
      await this.tell(
        owner,
        platformActionNotice({
          kind: 'stream_end',
          category: input.category,
          reason: input.reason,
          streamTitle: stream.title
        }),
        '/studio',
        id
      );
    }
    return stream;
  }

  /* ---------------- account appeals ---------------- */

  private async appealRows(where: Prisma.AccountAppealWhereInput): Promise<AccountAppealDTO[]> {
    const rows = await prisma.accountAppeal.findMany({
      where,
      orderBy: { createdAt: where.status === 'PENDING' ? 'asc' : 'desc' },
      take: 100,
      include: {
        user: {
          select: {
            id: true,
            username: true,
            suspendedAt: true,
            suspendedUntil: true,
            suspensionCategory: true,
            suspensionReason: true
          }
        }
      }
    });
    const resolvers = new Map(
      (
        await prisma.user.findMany({
          where: { id: { in: rows.map((r) => r.resolvedById).filter((x): x is string => !!x) } },
          select: { id: true, username: true }
        })
      ).map((u) => [u.id, u.username])
    );
    return rows.map((r) => ({
      id: r.id,
      user: { id: r.user.id, username: r.user.username, suspended: isSuspended(r.user) },
      message: r.message,
      status: r.status,
      suspension: isSuspended(r.user)
        ? {
            category: (r.user.suspensionCategory as PlatformReasonCategory | null) ?? null,
            reason: r.user.suspensionReason,
            at: r.user.suspendedAt?.toISOString() ?? null,
            until: r.user.suspendedUntil?.toISOString() ?? null
          }
        : null,
      resolvedBy: r.resolvedById ? (resolvers.get(r.resolvedById) ?? null) : null,
      resolution: r.resolution,
      createdAt: r.createdAt.toISOString(),
      resolvedAt: r.resolvedAt?.toISOString() ?? null
    }));
  }

  appeals(status?: 'PENDING' | 'APPROVED' | 'DENIED'): Promise<AccountAppealDTO[]> {
    return this.appealRows(status ? { status } : {});
  }

  async resolveAppeal(
    actor: Actor,
    id: string,
    approve: boolean,
    resolution?: string
  ): Promise<AccountAppealDTO> {
    const appeal = await prisma.accountAppeal.findUnique({
      where: { id },
      include: { user: true }
    });
    if (!appeal) throw new StreamError(404, 'NOT_FOUND', 'Appeal not found');
    if (appeal.status !== 'PENDING')
      throw new StreamError(409, 'ALREADY_RESOLVED', 'Already resolved');
    await prisma.accountAppeal.update({
      where: { id },
      data: {
        status: approve ? 'APPROVED' : 'DENIED',
        resolvedById: actor.id,
        resolvedAt: new Date(),
        resolution: resolution || null
      }
    });
    if (approve) {
      await prisma.user.update({
        where: { id: appeal.userId },
        data: {
          suspendedAt: null,
          suspendedUntil: null,
          suspensionCategory: null,
          suspensionReason: null,
          suspendedById: null
        }
      });
    }
    await audit(
      actor,
      approve ? 'appeal.approve' : 'appeal.deny',
      { type: 'user', id: appeal.userId, label: appeal.user.username },
      { resolution: resolution || null }
    );
    await this.tell(
      appeal.user,
      platformActionNotice({ kind: approve ? 'appeal_approved' : 'appeal_denied', resolution }),
      '/login'
    );
    return (await this.appealRows({ id }))[0];
  }

  /* ---------------- platform settings ---------------- */

  getSettings(): Promise<PlatformSettingsDTO> {
    return getPlatformSettings(true);
  }

  async updateSettings(actor: Actor, input: PlatformSettingsInput): Promise<PlatformSettingsDTO> {
    const before = await getPlatformSettings(true);
    const data = {
      ...input,
      ...(input.announcementUntil !== undefined
        ? { announcementUntil: input.announcementUntil ? new Date(input.announcementUntil) : null }
        : {}),
      updatedById: actor.id
    };
    await prisma.platformSettings.upsert({
      where: { id: 'global' },
      create: { id: 'global', ...data },
      update: data
    });
    invalidatePlatformSettings();
    const changed = Object.keys(input).filter(
      (k) =>
        JSON.stringify(before[k as keyof PlatformSettingsDTO]) !==
        JSON.stringify(input[k as keyof PlatformSettingsInput])
    );
    await audit(
      actor,
      'settings.update',
      { type: 'settings', label: 'Platform settings' },
      {
        changed
      }
    );
    return getPlatformSettings(true);
  }

  /* ---------------- staff (super admin) ---------------- */

  async staff(): Promise<StaffListResponse> {
    const [members, invites] = await Promise.all([
      prisma.user.findMany({
        where: { role: { in: ['ADMIN', 'SUPER_ADMIN'] } },
        orderBy: [{ role: 'desc' }, { createdAt: 'asc' }]
      }),
      prisma.staffInvite.findMany({
        include: { invitedBy: { select: { username: true } } },
        orderBy: { createdAt: 'desc' }
      })
    ]);
    return {
      members: members.map((u) => ({
        id: u.id,
        username: u.username,
        email: u.email,
        displayName: u.displayName,
        avatarUrl: imageUrl(u.avatarKey),
        role: u.role as StaffRole,
        createdAt: u.createdAt.toISOString()
      })),
      invites: invites.map((i) => ({
        id: i.id,
        email: i.email,
        role: i.role as StaffRole,
        invitedBy: i.invitedBy?.username ?? null,
        createdAt: i.createdAt.toISOString()
      }))
    };
  }

  /**
   * Gives a staff role to an email. Existing accounts get it immediately; otherwise an
   * invite is stored (and emailed) and applied when that email signs up.
   */
  async inviteStaff(
    actor: Actor,
    rawEmail: string,
    role: StaffRole
  ): Promise<{ status: 'granted' | 'invited' }> {
    const email = rawEmail.trim().toLowerCase();
    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: 'insensitive' } }
    });
    if (user) {
      if (user.suspendedAt)
        throw new StreamError(
          400,
          'USER_SUSPENDED',
          'Unsuspend this account before making it staff'
        );
      await this.setRole(actor, user.id, role);
      return { status: 'granted' };
    }
    await prisma.staffInvite.upsert({
      where: { email },
      create: { email, role, invitedById: actor.id },
      update: { role, invitedById: actor.id }
    });
    const url = `${config.frontendUrl}/signup`;
    await sendMail({
      to: email,
      subject: `You're invited to help run StreamLine`,
      ...actionEmail({
        heading: `You've been invited as ${role === 'SUPER_ADMIN' ? 'a super admin' : 'an admin'}`,
        body: `${actor.username} invited you to the StreamLine team. Create an account with this email address and your staff access is applied automatically.`,
        action: 'Create your account',
        url,
        footer: 'If you were not expecting this, you can ignore this email.'
      })
    }).catch(() => undefined);
    await audit(actor, 'staff.invite', { type: 'invite', label: email }, { role });
    return { status: 'invited' };
  }

  /** Changes a user's platform role. The last active super admin cannot be demoted. */
  async setRole(actor: Actor, userId: string, role: UserRole): Promise<void> {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) throw new StreamError(404, 'NOT_FOUND', 'User not found');
    if (user.role === role) return;
    if (user.role === 'SUPER_ADMIN') {
      const others = await prisma.user.count({
        where: { role: 'SUPER_ADMIN', suspendedAt: null, id: { not: userId } }
      });
      if (others === 0)
        throw new StreamError(
          400,
          'LAST_SUPER_ADMIN',
          'This is the last super admin. Make someone else a super admin first.'
        );
    }
    await prisma.user.update({ where: { id: userId }, data: { role } });
    await audit(
      actor,
      'staff.role',
      { type: 'user', id: userId, label: user.username },
      {
        from: user.role,
        to: role
      }
    );
  }

  async cancelInvite(actor: Actor, id: string): Promise<void> {
    const invite = await prisma.staffInvite.findUnique({ where: { id } });
    if (!invite) throw new StreamError(404, 'NOT_FOUND', 'Invite not found');
    await prisma.staffInvite.delete({ where: { id } });
    await audit(actor, 'staff.invite.cancel', { type: 'invite', label: invite.email });
  }

  async auditLog(limit = 100): Promise<AuditEntryDTO[]> {
    return (await this.auditPage({ limit: Math.min(Math.max(limit, 1), 200) })).entries;
  }

  async auditPage(q: {
    action?: string;
    actor?: string;
    target?: string;
    before?: string;
    limit: number;
  }): Promise<AuditPage> {
    let cursor: Date | undefined;
    if (q.before) {
      cursor = (
        await prisma.auditLog.findUnique({ where: { id: q.before }, select: { createdAt: true } })
      )?.createdAt;
    }
    const where: Prisma.AuditLogWhereInput = {
      ...(q.action ? { action: { startsWith: q.action } } : {}),
      ...(q.actor ? { actorName: { equals: q.actor, mode: 'insensitive' } } : {}),
      ...(q.target
        ? {
            OR: [
              { targetLabel: { contains: q.target, mode: 'insensitive' } },
              ...(UUID_RE.test(q.target) ? [{ targetId: q.target }] : [])
            ]
          }
        : {}),
      ...(cursor ? { createdAt: { lt: cursor } } : {})
    };
    const [rows, actions] = await Promise.all([
      prisma.auditLog.findMany({ where, orderBy: { createdAt: 'desc' }, take: q.limit + 1 }),
      prisma.auditLog.findMany({
        distinct: ['action'],
        select: { action: true },
        orderBy: { action: 'asc' }
      })
    ]);
    const page = rows.slice(0, q.limit);
    return {
      entries: page.map((r) => ({
        id: r.id,
        actorName: r.actorName,
        action: r.action,
        targetType: r.targetType,
        targetId: r.targetId,
        targetLabel: r.targetLabel,
        details: (r.details as Record<string, unknown> | null) ?? null,
        createdAt: r.createdAt.toISOString()
      })),
      nextCursor: rows.length > q.limit ? page[page.length - 1].id : null,
      actions: actions.map((a) => a.action)
    };
  }

  /** CSV of the audit log (up to 10,000 rows matching the filters). */
  async auditCsv(q: { action?: string; actor?: string; target?: string }): Promise<string> {
    const { entries } = await this.auditPage({ ...q, limit: 10_000 });
    const cell = (v: unknown) => {
      const t = v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v);
      const safe = /^[=+\-@]/.test(t) ? `'${t}` : t;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const head = ['time', 'actor', 'action', 'target_type', 'target_id', 'target', 'details'];
    return [
      head.join(','),
      ...entries.map((e) =>
        [e.createdAt, e.actorName, e.action, e.targetType, e.targetId, e.targetLabel, e.details]
          .map(cell)
          .join(',')
      )
    ].join('\n');
  }

  /* ---------------- categories ---------------- */

  async categories(): Promise<AdminCategoryDTO[]> {
    const rows = await prisma.category.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { streams: true } } }
    });
    return rows.map((c) => ({
      id: c.id,
      slug: c.slug,
      name: c.name,
      streams: c._count.streams,
      createdAt: c.createdAt.toISOString()
    }));
  }

  async createCategory(actor: Actor, input: CategoryInput): Promise<AdminCategoryDTO> {
    const slug = input.slug || slugify(input.name);
    if (!slug)
      throw new StreamError(400, 'VALIDATION_ERROR', 'Choose a name with letters or numbers');
    try {
      const c = await prisma.category.create({ data: { name: input.name, slug } });
      await audit(actor, 'category.create', { type: 'category', id: c.id, label: c.name });
      return {
        id: c.id,
        slug: c.slug,
        name: c.name,
        streams: 0,
        createdAt: c.createdAt.toISOString()
      };
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw new StreamError(409, 'CATEGORY_EXISTS', 'A category with that slug already exists');
      throw err;
    }
  }

  async updateCategory(actor: Actor, id: string, input: CategoryInput): Promise<void> {
    const existing = await prisma.category.findUnique({ where: { id } });
    if (!existing) throw new StreamError(404, 'NOT_FOUND', 'Category not found');
    try {
      await prisma.category.update({
        where: { id },
        data: { name: input.name, ...(input.slug ? { slug: input.slug } : {}) }
      });
    } catch (err) {
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002')
        throw new StreamError(409, 'CATEGORY_EXISTS', 'A category with that slug already exists');
      throw err;
    }
    await audit(
      actor,
      'category.update',
      { type: 'category', id, label: input.name },
      {
        from: existing.name
      }
    );
  }

  /** Deletes a category; its streams become uncategorised. */
  async deleteCategory(actor: Actor, id: string): Promise<void> {
    const existing = await prisma.category.findUnique({ where: { id } });
    if (!existing) throw new StreamError(404, 'NOT_FOUND', 'Category not found');
    await prisma.category.delete({ where: { id } });
    await audit(actor, 'category.delete', { type: 'category', id, label: existing.name });
  }
}

export const adminService = new AdminService();
