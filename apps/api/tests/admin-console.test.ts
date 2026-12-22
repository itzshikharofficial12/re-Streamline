import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';
import { Redis } from 'ioredis';
import { CHAT_EVENTS_CHANNEL, type ChatBusEvent } from '@streamline/types';
import { config } from '../src/config/env.js';
import { closeRedis, waitForRedis } from '../src/lib/redis.js';
import { invalidatePlatformSettings, primePlatformSettings } from '../src/lib/platform.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'SuperSecurePassword123!';

describe('Admin console: dashboard, triage, users, suspensions, appeals, settings', () => {
  const app = createApp();
  const sfx = Date.now().toString().slice(-8);
  const mk = (n: string) => ({
    name: `ac_${n}_${sfx}`,
    email: `ac_${n}_${sfx}@streamline.live`,
    agent: request.agent(app),
    id: ''
  });
  const boss = mk('boss');
  const admin = mk('admin');
  const target = mk('target');
  const r1 = mk('rep1');
  const r2 = mk('rep2');
  const r3 = mk('rep3');
  const all = [boss, admin, target, r1, r2, r3];
  const sub = new Redis(config.redisUrl);
  const events: ChatBusEvent[] = [];
  /** Waits (up to 2 s) for a chat bus event, like the moderation suites. */
  const waitForEvent = async (match: (e: ChatBusEvent) => boolean) => {
    for (let i = 0; i < 40 && !events.some(match); i++) await new Promise((r) => setTimeout(r, 50));
    return events.some(match);
  };
  const send = (
    a: request.Agent | ReturnType<typeof request>,
    method: 'post' | 'patch' | 'put' | 'delete',
    url: string,
    body?: object
  ) => a[method](url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);
  const login = (u: { email: string }) =>
    send(request(app), 'post', '/auth/login', { email: u.email, password: PASSWORD });

  before(async () => {
    assert.ok(await waitForRedis());
    await sub.subscribe(CHAT_EVENTS_CHANNEL);
    sub.on('message', (_c, raw) => events.push(JSON.parse(raw)));
    for (const u of all) {
      const res = await send(u.agent, 'post', '/auth/signup', {
        email: u.email,
        username: u.name,
        password: PASSWORD,
        acceptTerms: true
      });
      assert.equal(res.status, 201);
      u.id = res.body.data.user.id;
    }
    await prisma.user.update({ where: { id: boss.id }, data: { role: 'SUPER_ADMIN' } });
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
  });

  after(async () => {
    invalidatePlatformSettings();
    await prisma.user.deleteMany({ where: { username: { in: all.map((u) => u.name) } } });
    sub.disconnect();
    await closeRedis();
  });

  it('records terms acceptance at signup', async () => {
    const u = await prisma.user.findUnique({ where: { id: target.id } });
    assert.ok(u?.termsAcceptedAt);
  });

  it('serves the dashboard with 30-day series and system health', async () => {
    const res = await admin.agent.get('/admin/dashboard');
    assert.equal(res.status, 200);
    const d = res.body.data;
    assert.equal(d.series.length, 30);
    assert.equal(d.health.database.ok, true);
    assert.ok(d.totals.users >= all.length);
    assert.equal((await target.agent.get('/admin/dashboard')).status, 403);
  });

  it('prioritises reports by reason and escalates repeated reports', async () => {
    const report = (u: typeof r1, reason: string) =>
      send(u.agent, 'post', '/reports', { targetType: 'USER', username: target.name, reason });
    assert.equal((await report(r1, 'spam')).status, 201);
    assert.equal((await report(r2, 'self_harm')).status, 201);
    const rows = await prisma.report.findMany({ where: { targetUserId: target.id } });
    assert.equal(rows.find((r) => r.reporterId === r1.id)?.priority, 'LOW');
    assert.equal(rows.find((r) => r.reporterId === r2.id)?.priority, 'URGENT');
    assert.equal((await report(r3, 'spam')).status, 201);
    const after = await prisma.report.findMany({ where: { targetUserId: target.id } });
    assert.equal(after.find((r) => r.reporterId === r1.id)?.priority, 'HIGH', 'escalated');

    const page = await admin.agent.get(`/admin/reports?target=${target.id}`);
    assert.equal(page.body.data.reports.length, 3);
    assert.equal(page.body.data.reports[0].priority, 'URGENT', 'priority first');
    assert.equal(page.body.data.reports[0].openOnTarget, 3);
    assert.equal((await admin.agent.get('/admin/reports?sort=bogus')).status, 400);
  });

  it('claims, re-prioritises and bulk-closes reports with a resolution', async () => {
    const reports = (await admin.agent.get(`/admin/reports?target=${target.id}`)).body.data
      .reports as { id: string }[];
    const [a, b, c] = reports.map((r) => r.id);
    assert.equal((await send(admin.agent, 'post', `/admin/reports/${a}/claim`)).status, 200);
    const mine = await admin.agent.get('/admin/reports?assigned=me');
    assert.deepEqual(
      mine.body.data.reports.map((r: { id: string }) => r.id),
      [a]
    );
    assert.equal(mine.body.data.reports[0].assignedTo, admin.name);
    assert.equal(
      (await send(admin.agent, 'patch', `/admin/reports/${b}`, { priority: 'LOW' })).status,
      200
    );
    const bulk = await send(admin.agent, 'post', '/admin/reports/bulk', {
      ids: [b, c],
      action: 'dismiss',
      resolution: 'Not a violation'
    });
    assert.equal(bulk.body.data.updated, 2);
    const done = await admin.agent.get(`/admin/reports?status=DISMISSED&target=${target.id}`);
    assert.equal(done.body.data.reports[0].resolution, 'Not a violation');
    assert.equal(done.body.data.reports[0].resolvedBy, admin.name);
  });

  it('lists users with filters and builds the 360° view', async () => {
    const reported = await admin.agent.get(`/admin/users?status=reported&q=${target.name}`);
    assert.equal(reported.body.data.users[0].username, target.name);
    assert.equal(reported.body.data.users[0].openReports, 1);
    const staff = await admin.agent.get(`/admin/users?status=staff&q=ac_`);
    assert.ok(staff.body.data.users.every((u: { role: string }) => u.role !== 'USER'));
    const detail = await admin.agent.get(`/admin/users/${target.id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.stats.reportsAgainst, 3);
    assert.equal(detail.body.data.reports.length, 3);
    assert.ok(detail.body.data.activeSessions >= 1);
    assert.equal((await admin.agent.get('/admin/users?status=nope')).status, 400);
  });

  it('suspends with a reason and duration; the user sees why, appeals, and is restored', async () => {
    const open = (await admin.agent.get(`/admin/reports?target=${target.id}`)).body.data.reports;
    assert.equal(
      (await send(admin.agent, 'post', `/admin/users/${target.id}/suspend`, {})).status,
      400,
      'a reason is required'
    );
    const res = await send(admin.agent, 'post', `/admin/users/${target.id}/suspend`, {
      category: 'harassment',
      reason: 'Repeated abuse in chat',
      durationHours: 72,
      resolveReportIds: open.map((r: { id: string }) => r.id)
    });
    assert.equal(res.status, 200);
    assert.ok(
      await waitForEvent((e) => e.type === 'user-suspended' && e.userId === target.id),
      'chat is told to disconnect the suspended user'
    );
    assert.equal(
      await prisma.report.count({ where: { targetUserId: target.id, status: 'OPEN' } }),
      0
    );

    const denied = await login(target);
    assert.equal(denied.status, 403);
    assert.equal(denied.body.error.details.category, 'harassment');
    assert.equal(denied.body.error.details.reason, 'Repeated abuse in chat');
    assert.ok(new Date(denied.body.error.details.until).getTime() > Date.now() + 70 * 3600_000);
    const notice = await prisma.notification.findFirst({
      where: { userId: target.id, type: 'PLATFORM_ACTION' }
    });
    assert.match(notice!.title!, /suspended until/);

    // wrong password reveals nothing
    const wrong = await send(request(app), 'post', '/auth/suspension', {
      email: target.email,
      password: 'nope'
    });
    assert.equal(wrong.status, 401);
    const info = await send(request(app), 'post', '/auth/suspension', {
      email: target.email,
      password: PASSWORD
    });
    assert.equal(info.body.data.category, 'harassment');
    assert.equal(info.body.data.appeal, null);

    const appeal = (message: string) =>
      send(request(app), 'post', '/auth/suspension/appeal', {
        email: target.email,
        password: PASSWORD,
        message
      });
    assert.equal((await appeal('too short')).status, 400);
    const ok = await appeal('I understand what I did and it will not happen again, sorry.');
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.appeal.status, 'PENDING');
    assert.equal((await appeal('Another appeal while one is pending, please review.')).status, 409);

    const list = await admin.agent.get('/admin/appeals?status=PENDING');
    const mineAppeal = list.body.data.appeals.find(
      (a: { user: { id: string } }) => a.user.id === target.id
    );
    assert.equal(mineAppeal.suspension.category, 'harassment');
    const resolved = await send(admin.agent, 'post', `/admin/appeals/${mineAppeal.id}/resolve`, {
      approve: true,
      resolution: 'Second chance'
    });
    assert.equal(resolved.body.data.appeal.status, 'APPROVED');
    assert.equal((await login(target)).status, 200, 'restored');

    const history = (await admin.agent.get(`/admin/users/${target.id}`)).body.data.history.map(
      (h: { action: string }) => h.action
    );
    assert.ok(history.includes('user.suspend') && history.includes('appeal.approve'));
  });

  it('lets a temporary suspension expire on its own', async () => {
    await prisma.user.update({
      where: { id: r1.id },
      data: {
        suspendedAt: new Date(Date.now() - 7200_000),
        suspendedUntil: new Date(Date.now() - 1000),
        suspensionCategory: 'spam'
      }
    });
    assert.equal((await login(r1)).status, 200);
    const u = await prisma.user.findUnique({ where: { id: r1.id } });
    assert.equal(u?.suspendedAt, null, 'cleared on sign-in');
  });

  it('revokes sessions and verifies email', async () => {
    const res = await send(admin.agent, 'post', `/admin/users/${r2.id}/revoke-sessions`);
    assert.ok(res.body.data.revoked >= 1);
    assert.equal(
      (await send(admin.agent, 'post', `/admin/users/${r2.id}/verify-email`)).status,
      200
    );
    assert.ok((await prisma.user.findUnique({ where: { id: r2.id } }))?.emailVerifiedAt);
  });

  // staff.test.ts (running in parallel) briefly demotes every other super admin.
  const ensureBoss = () =>
    prisma.user.update({ where: { id: boss.id }, data: { role: 'SUPER_ADMIN' } });
  /** Runs a super-admin request, retrying once if a parallel suite demoted us meanwhile. */
  const asBoss = async (fn: () => Promise<request.Response>) => {
    await ensureBoss();
    const res = await fn();
    if (res.status !== 403) return res;
    await ensureBoss();
    return fn();
  };

  it('lets only super admins change platform settings, and audits it', async () => {
    await ensureBoss();
    assert.equal((await admin.agent.get('/admin/settings')).status, 200);
    assert.equal(
      (await send(admin.agent, 'patch', '/admin/settings', { contactEmail: 'x@y.z' })).status,
      403
    );
    assert.equal(
      (await asBoss(() => send(boss.agent, 'patch', '/admin/settings', { minimumAge: 5 }))).status,
      400
    );
    assert.equal(
      (
        await asBoss(() =>
          send(boss.agent, 'patch', '/admin/settings', { announcementLink: 'javascript:x' })
        )
      ).status,
      400
    );
    const before = (await asBoss(() => boss.agent.get('/admin/settings'))).body.data;
    const res = await asBoss(() =>
      send(boss.agent, 'patch', '/admin/settings', {
        operatorName: before.operatorName ?? 'StreamLine Test Operator'
      })
    );
    assert.equal(res.status, 200);
    const audit = await asBoss(() => boss.agent.get('/admin/audit?action=settings.'));
    assert.equal(audit.body.data.entries[0].action, 'settings.update');
    const status = await request(app).get('/platform/status');
    assert.equal(status.status, 200);
    assert.ok(status.body.data.legal.operatorName);
  });

  it('closed sign-ups block new accounts but not invited staff', async () => {
    primePlatformSettings({ signupsEnabled: false });
    try {
      const res = await send(request(app), 'post', '/auth/signup', {
        email: `ac_closed_${sfx}@streamline.live`,
        username: `ac_closed_${sfx}`,
        password: PASSWORD
      });
      assert.equal(res.status, 403);
      assert.equal(res.body.error.code, 'SIGNUPS_DISABLED');
      await prisma.staffInvite.create({
        data: { email: `ac_inv_${sfx}@streamline.live`, role: 'ADMIN', invitedById: boss.id }
      });
      const invited = await send(request(app), 'post', '/auth/signup', {
        email: `ac_inv_${sfx}@streamline.live`,
        username: `ac_inv_${sfx}`,
        password: PASSWORD
      });
      assert.equal(invited.status, 201);
    } finally {
      invalidatePlatformSettings();
      await prisma.user.deleteMany({ where: { username: `ac_inv_${sfx}` } });
    }
  });

  it('maintenance mode blocks writes for non-staff only', async () => {
    primePlatformSettings({ maintenanceMode: true, maintenanceMessage: 'Back at 5' });
    try {
      const blocked = await send(target.agent, 'post', '/streams', { title: 'x' });
      assert.equal(blocked.status, 503);
      assert.equal(blocked.body.error.message, 'Back at 5');
      assert.equal((await target.agent.get('/streams/live')).status !== 503, true, 'reads work');
      assert.equal((await login(r3)).status, 200, 'sign-in works');
      const staff = await send(admin.agent, 'post', '/streams', { title: 'staff test' });
      assert.notEqual(staff.status, 503);
    } finally {
      invalidatePlatformSettings();
    }
  });

  it('pages and exports the audit log as CSV', async () => {
    await ensureBoss();
    const page = await asBoss(() => boss.agent.get('/admin/audit?limit=2'));
    assert.equal(page.body.data.entries.length, 2);
    assert.ok(page.body.data.nextCursor);
    assert.ok(page.body.data.actions.includes('user.suspend'));
    const csv = await asBoss(() => boss.agent.get(`/admin/audit/export?target=${target.name}`));
    assert.equal(csv.status, 200);
    assert.match(csv.headers['content-type'], /text\/csv/);
    assert.match(csv.text, /^time,actor,action/);
    assert.match(csv.text, /user\.suspend/);
    assert.equal((await admin.agent.get('/admin/audit/export')).status, 403);
  });
});
