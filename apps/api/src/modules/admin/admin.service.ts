import { prisma, Prisma } from '@streamline/database';
import type {
  AdminCategoryDTO,
  AdminOverview,
  AdminUser,
  AuditEntryDTO,
  ReportDTO,
  StaffListResponse,
  StaffRole,
  StreamDTO,
  UserRole
} from '@streamline/types';
import type { CategoryInput } from '@streamline/validation';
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

  async closeReport(id: string, actor: Actor, outcome: 'RESOLVED' | 'DISMISSED'): Promise<void> {
    const res = await prisma.report.updateMany({
      where: { id, status: 'OPEN' },
      data: { status: outcome, resolvedById: actor.id, resolvedAt: new Date() }
    });
    if (res.count === 0) throw new StreamError(404, 'NOT_FOUND', 'Open report not found');
    await audit(actor, outcome === 'RESOLVED' ? 'report.resolve' : 'report.dismiss', {
      type: 'report',
      id
    });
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
  async suspend(actor: Actor, userId: string): Promise<void> {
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
    await audit(actor, 'user.suspend', { type: 'user', id: userId, label: user.username });
  }

  async unsuspend(actor: Actor, userId: string): Promise<void> {
    const user = await prisma.user.update({ where: { id: userId }, data: { suspendedAt: null } });
    await audit(actor, 'user.unsuspend', { type: 'user', id: userId, label: user.username });
  }

  async liveStreams(): Promise<StreamDTO[]> {
    return streamsService.listAllLive();
  }

  async endStream(actor: Actor, id: string): Promise<StreamDTO> {
    const stream = await streamsService.forceEnd(id);
    await audit(
      actor,
      'stream.end',
      { type: 'stream', id, label: stream.title },
      {
        creator: stream.creator.username
      }
    );
    return stream;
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
    const rows = await prisma.auditLog.findMany({
      orderBy: { createdAt: 'desc' },
      take: Math.min(Math.max(limit, 1), 200)
    });
    return rows.map((r) => ({
      id: r.id,
      actorName: r.actorName,
      action: r.action,
      targetType: r.targetType,
      targetId: r.targetId,
      targetLabel: r.targetLabel,
      details: (r.details as Record<string, unknown> | null) ?? null,
      createdAt: r.createdAt.toISOString()
    }));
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
