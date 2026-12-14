import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';
import { testOutbox } from '../src/lib/mailer.js';

const ORIGIN = 'http://localhost:3000';
const PASS = 'SuperSecurePassword123!';

describe('Super admin: staff, categories and audit log', () => {
  const app = createApp();
  const sfx = Date.now().toString().slice(-8);
  const mk = (n: string) => ({ name: `sa_${n}_${sfx}`, agent: request.agent(app), id: '' });
  const owner = mk('owner');
  const admin = mk('admin');
  const user = mk('user');
  const invitedEmail = `sa_new_${sfx}@streamline.live`;
  const send = (
    a: request.Agent,
    method: 'post' | 'patch' | 'delete',
    url: string,
    body?: object
  ) => a[method](url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);

  before(async () => {
    for (const u of [owner, admin, user]) {
      const res = await send(u.agent, 'post', '/auth/signup', {
        email: `${u.name}@streamline.live`,
        username: u.name,
        password: PASS
      });
      u.id = res.body.data.user.id;
    }
    await prisma.user.update({ where: { id: owner.id }, data: { role: 'SUPER_ADMIN' } });
    await prisma.user.update({ where: { id: admin.id }, data: { role: 'ADMIN' } });
  });
  after(async () => {
    const names = [owner.name, admin.name, user.name, `sa_new_${sfx}`];
    await prisma.auditLog.deleteMany({ where: { actorName: { in: names } } });
    await prisma.staffInvite.deleteMany({ where: { email: invitedEmail } });
    await prisma.category.deleteMany({ where: { slug: { startsWith: `cat-${sfx}` } } });
    await prisma.user.deleteMany({ where: { username: { in: names } } });
  });

  it('staff and audit routes are super-admin only; admins keep moderation access', async () => {
    assert.equal((await admin.agent.get('/admin/staff')).status, 403);
    assert.equal((await admin.agent.get('/admin/audit')).status, 403);
    assert.equal((await admin.agent.get('/admin/overview')).status, 200, 'admins still moderate');
    assert.equal((await user.agent.get('/admin/categories')).status, 403);
    assert.equal((await owner.agent.get('/admin/staff')).status, 200);
  });

  it('grants a role to an existing account immediately, and invites unknown emails', async () => {
    const granted = await send(owner.agent, 'post', '/admin/staff', {
      email: `${user.name}@streamline.live`,
      role: 'ADMIN'
    });
    assert.equal(granted.body.data.status, 'granted');
    assert.equal((await user.agent.get('/auth/me')).body.data.user.role, 'ADMIN');

    const before = testOutbox.length;
    const invited = await send(owner.agent, 'post', '/admin/staff', {
      email: invitedEmail.toUpperCase(),
      role: 'SUPER_ADMIN'
    });
    assert.equal(invited.body.data.status, 'invited');
    assert.equal(testOutbox.length, before + 1, 'invite email sent');
    assert.equal(testOutbox.at(-1)?.to, invitedEmail);

    const list = await owner.agent.get('/admin/staff');
    assert.ok(list.body.data.members.some((m: { username: string }) => m.username === user.name));
    assert.ok(list.body.data.invites.some((i: { email: string }) => i.email === invitedEmail));
  });

  it('applies a pending invite when that email signs up', async () => {
    const res = await send(request.agent(app), 'post', '/auth/signup', {
      email: invitedEmail,
      username: `sa_new_${sfx}`,
      password: PASS
    });
    assert.equal(res.body.data.user.role, 'SUPER_ADMIN');
    assert.equal(await prisma.staffInvite.count({ where: { email: invitedEmail } }), 0);
    // demote again so the "last super admin" check below is deterministic
    await prisma.user.update({ where: { username: `sa_new_${sfx}` }, data: { role: 'USER' } });
  });

  it('protects the last super admin and staff from suspension', async () => {
    // Other suites run in parallel against this database: put their super admins back.
    const others = await prisma.user.findMany({
      where: { role: 'SUPER_ADMIN', id: { not: owner.id } },
      select: { id: true }
    });
    await prisma.user.updateMany({
      where: { id: { in: others.map((o) => o.id) } },
      data: { role: 'ADMIN' }
    });
    let last;
    try {
      last = await send(owner.agent, 'patch', `/admin/staff/${owner.id}`, { role: 'ADMIN' });
    } finally {
      await prisma.user.updateMany({
        where: { id: { in: others.map((o) => o.id) } },
        data: { role: 'SUPER_ADMIN' }
      });
    }
    assert.equal(last.body.error.code, 'LAST_SUPER_ADMIN');
    const susp = await send(owner.agent, 'post', `/admin/users/${user.id}/suspend`, {
      category: 'spam'
    });
    assert.equal(susp.body.error.code, 'CANNOT_SUSPEND_ADMIN');
    assert.equal(
      (await send(owner.agent, 'patch', `/admin/staff/${user.id}`, { role: 'USER' })).status,
      200
    );
    assert.equal((await user.agent.get('/auth/me')).body.data.user.role, 'USER');
  });

  it('manages categories (slug generated, duplicates rejected, delete uncategorises)', async () => {
    const c = await send(admin.agent, 'post', '/admin/categories', { name: `Cat ${sfx} Ops` });
    assert.equal(c.status, 201);
    assert.equal(c.body.data.category.slug, `cat-${sfx}-ops`);
    const dup = await send(admin.agent, 'post', '/admin/categories', {
      name: 'Dup',
      slug: `cat-${sfx}-ops`
    });
    assert.equal(dup.status, 409);
    const id = c.body.data.category.id;
    assert.equal(
      (await send(admin.agent, 'patch', `/admin/categories/${id}`, { name: 'Renamed' })).status,
      200
    );
    assert.equal((await send(admin.agent, 'delete', `/admin/categories/${id}`)).status, 200);
  });

  it('records every action in the audit log', async () => {
    const res = await owner.agent.get('/admin/audit');
    const actions = res.body.data.entries
      .filter((e: { actorName: string }) => [owner.name, admin.name].includes(e.actorName))
      .map((e: { action: string }) => e.action);
    for (const a of [
      'staff.role',
      'staff.invite',
      'category.create',
      'category.update',
      'category.delete'
    ])
      assert.ok(actions.includes(a), `missing ${a}`);
  });
});
