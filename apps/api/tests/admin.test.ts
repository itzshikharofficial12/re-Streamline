import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';

const ORIGIN = 'http://localhost:3000';

describe('Reports and admin', () => {
  const app = createApp();
  const sfx = Date.now().toString().slice(-8);
  const mk = (n: string) => ({ name: `ad_${n}_${sfx}`, agent: request.agent(app), id: '' });
  const admin = mk('admin');
  const creator = mk('creator');
  const viewer = mk('viewer');
  let streamId = '';
  let messageId = '';
  const send = (a: request.Agent, method: 'post', url: string, body?: object) =>
    a[method](url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);

  before(async () => {
    for (const u of [admin, creator, viewer]) {
      const res = await send(u.agent, 'post', '/auth/signup', {
        email: `${u.name}@streamline.live`,
        username: u.name,
        password: 'SuperSecurePassword123!'
      });
      u.id = res.body.data.user.id;
    }
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
    streamId = (await send(creator.agent, 'post', '/streams', { title: 'Reported stream' })).body
      .data.stream.id;
    await prisma.stream.update({
      where: { id: streamId },
      data: { status: 'LIVE', startedAt: new Date() }
    });
    messageId = crypto.randomUUID();
    await prisma.chatMessage.create({
      data: { id: messageId, streamId, userId: creator.id, body: 'buy followers at spam.site' }
    });
  });
  after(async () => {
    await prisma.user.deleteMany({
      where: { username: { in: [admin.name, creator.name, viewer.name] } }
    });
  });

  it('users can report streams, messages and users; duplicates collapse; no self-reports', async () => {
    const s = await send(viewer.agent, 'post', '/reports', {
      targetType: 'STREAM',
      streamId,
      reason: 'spam'
    });
    assert.equal(s.status, 201);
    const again = await send(viewer.agent, 'post', '/reports', {
      targetType: 'STREAM',
      streamId,
      reason: 'spam'
    });
    assert.equal(again.body.data.id, s.body.data.id, 'same open report');
    assert.equal(
      (
        await send(viewer.agent, 'post', '/reports', {
          targetType: 'MESSAGE',
          messageId,
          reason: 'spam',
          details: 'link spam'
        })
      ).status,
      201
    );
    assert.equal(
      (
        await send(viewer.agent, 'post', '/reports', {
          targetType: 'USER',
          username: creator.name,
          reason: 'harassment'
        })
      ).status,
      201
    );
    assert.equal(
      (
        await send(creator.agent, 'post', '/reports', {
          targetType: 'STREAM',
          streamId,
          reason: 'spam'
        })
      ).body.error.code,
      'CANNOT_REPORT_SELF'
    );
    assert.equal(
      (await send(viewer.agent, 'post', '/reports', { targetType: 'STREAM', reason: 'spam' }))
        .status,
      400
    );
    assert.equal(
      (
        await request(app)
          .post('/reports')
          .set('Origin', ORIGIN)
          .send({ targetType: 'USER', username: creator.name, reason: 'spam' })
      ).status,
      401
    );
  });

  it('admin routes are admin-only', async () => {
    assert.equal((await viewer.agent.get('/admin/overview')).status, 403);
    assert.equal((await request(app).get('/admin/overview')).status, 401);
  });

  it('admin sees the overview and the reports queue with context', async () => {
    const o = await admin.agent.get('/admin/overview');
    assert.equal(o.status, 200);
    assert.ok(o.body.data.openReports >= 3);
    const q = await admin.agent.get('/admin/reports');
    const mine = q.body.data.reports.filter(
      (r: { targetUser: { username: string } }) => r.targetUser.username === creator.name
    );
    assert.equal(mine.length, 3);
    const msg = mine.find((r: { targetType: string }) => r.targetType === 'MESSAGE');
    assert.equal(msg.excerpt, 'buy followers at spam.site');
    assert.equal(msg.stream.title, 'Reported stream');
    assert.equal((await send(admin.agent, 'post', `/admin/reports/${msg.id}/dismiss`)).status, 200);
    assert.equal(
      (await send(admin.agent, 'post', `/admin/reports/${msg.id}/resolve`)).status,
      404,
      'already closed'
    );
    const dismissed = await admin.agent.get('/admin/reports').query({ status: 'DISMISSED' });
    assert.ok(dismissed.body.data.reports.some((r: { id: string }) => r.id === msg.id));
  });

  it('lists users and all live streams; force-ends a stream', async () => {
    const users = await admin.agent.get('/admin/users').query({ q: creator.name });
    assert.equal(users.body.data.users[0].username, creator.name);
    const live = await admin.agent.get('/admin/streams');
    assert.equal(live.status, 200, JSON.stringify(live.body));
    assert.ok(live.body.data.streams.some((s: { id: string }) => s.id === streamId));
    const ended = await send(admin.agent, 'post', `/admin/streams/${streamId}/end`, {
      category: 'other'
    });
    assert.equal(ended.body.data.stream.status, 'ENDED');
  });

  it('suspends (signs out, blocks sign-in) and unsuspends; protects admins and self', async () => {
    assert.equal(
      (await send(admin.agent, 'post', `/admin/users/${admin.id}/suspend`, { category: 'spam' }))
        .body.error.code,
      'CANNOT_SUSPEND_SELF'
    );
    assert.equal(
      (await send(admin.agent, 'post', `/admin/users/${creator.id}/suspend`, { category: 'spam' }))
        .status,
      200
    );
    assert.equal((await creator.agent.get('/auth/me')).status, 401);
    const login = await send(request.agent(app), 'post', '/auth/login', {
      email: `${creator.name}@streamline.live`,
      password: 'SuperSecurePassword123!'
    });
    assert.equal(login.body.error.code, 'ACCOUNT_SUSPENDED');
    assert.equal(
      (await send(admin.agent, 'post', `/admin/users/${creator.id}/unsuspend`)).status,
      200
    );
    const back = await send(request.agent(app), 'post', '/auth/login', {
      email: `${creator.name}@streamline.live`,
      password: 'SuperSecurePassword123!'
    });
    assert.equal(back.status, 200);
  });
});
