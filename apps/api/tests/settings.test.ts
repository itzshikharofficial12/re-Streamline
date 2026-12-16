import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';
import { closeRedis } from '../src/lib/redis.js';
import { testOutbox } from '../src/lib/mailer.js';
import { onStreamLive } from '../src/modules/notifications/notifications.service.js';

const ORIGIN = 'http://localhost:3000';
const PASSWORD = 'SuperSecurePassword123!';
const CHROME_MAC =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const SAFARI_IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

describe('Settings: sessions, username, email, preferences, bells, blocks, export, deletion', () => {
  const app = createApp();
  const sfx = Date.now().toString().slice(-8);
  const mk = (n: string) => ({
    name: `st_${n}_${sfx}`,
    email: `st_${n}_${sfx}@streamline.live`,
    agent: request.agent(app),
    id: ''
  });
  const me = mk('me');
  const creator = mk('cr');
  const other = mk('ot');
  const all = [me, creator, other];
  const send = (
    a: request.Agent | ReturnType<typeof request>,
    method: 'post' | 'put' | 'patch' | 'delete',
    url: string,
    body?: object,
    ua = CHROME_MAC
  ) =>
    a[method](url)
      .set('Origin', ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('User-Agent', ua)
      .send(body);
  const waitMail = async (to: string) => {
    for (let i = 0; i < 60; i++) {
      const mail = [...testOutbox].reverse().find((m) => m.to === to);
      if (mail) return mail;
      await new Promise((r) => setTimeout(r, 50));
    }
    return undefined;
  };

  before(async () => {
    for (const u of all) {
      const res = await send(u.agent, 'post', '/auth/signup', {
        email: u.email,
        username: u.name,
        password: PASSWORD
      });
      assert.equal(res.status, 201);
      u.id = res.body.data.user.id;
    }
  });

  after(async () => {
    await prisma.user.deleteMany({
      where: { OR: [{ username: { in: all.map((u) => u.name) } }, { username: `st_new_${sfx}` }] }
    });
    await closeRedis();
  });

  it('lists signed-in devices and signs one out', async () => {
    const phone = request.agent(app);
    const login = await send(
      phone,
      'post',
      '/auth/login',
      { email: me.email, password: PASSWORD },
      SAFARI_IPHONE
    );
    assert.equal(login.status, 200);
    const list = (await me.agent.get('/account/sessions')).body.data.sessions as {
      id: string;
      browser: string;
      os: string;
      device: string;
      current: boolean;
    }[];
    assert.equal(list.length, 2);
    assert.equal(list[0].current, true, 'this device first');
    assert.equal(list[0].browser, 'Chrome');
    assert.equal(list[0].os, 'macOS');
    const iphone = list.find((s) => !s.current)!;
    assert.equal(iphone.os, 'iOS');
    assert.equal(iphone.device, 'mobile');
    assert.equal((await send(me.agent, 'delete', `/account/sessions/${iphone.id}`)).status, 200);
    assert.equal((await me.agent.get('/account/sessions')).body.data.sessions.length, 1);
    const refresh = await send(phone, 'post', '/auth/refresh');
    assert.equal(refresh.status, 401, 'the signed-out device cannot refresh');
  });

  it('changes the username once per 30 days', async () => {
    assert.equal(
      (await send(me.agent, 'patch', '/account/username', { username: creator.name })).status,
      409,
      'taken'
    );
    const res = await send(me.agent, 'patch', '/account/username', { username: `st_new_${sfx}` });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.username, `st_new_${sfx}`);
    assert.ok(res.body.data.user.usernameChangedAt);
    const again = await send(me.agent, 'patch', '/account/username', { username: me.name });
    assert.equal(again.status, 429);
    // Put it back for the other tests.
    await prisma.user.update({
      where: { id: me.id },
      data: { username: me.name, usernameChangedAt: null }
    });
  });

  it('changes the email only after the new address confirms', async () => {
    const newEmail = `st_changed_${sfx}@streamline.live`;
    assert.equal(
      (await send(me.agent, 'post', '/account/email', { email: newEmail, password: 'wrong' }))
        .status,
      400
    );
    assert.equal(
      (await send(me.agent, 'post', '/account/email', { email: creator.email, password: PASSWORD }))
        .status,
      409
    );
    const ok = await send(me.agent, 'post', '/account/email', {
      email: newEmail,
      password: PASSWORD
    });
    assert.equal(ok.status, 200);
    assert.equal(
      (await prisma.user.findUnique({ where: { id: me.id } }))?.email,
      me.email,
      'unchanged yet'
    );
    const mail = await waitMail(newEmail);
    const token = /change=([A-Za-z0-9_-]+)/.exec(mail!.text)![1];
    assert.ok(await waitMail(me.email), 'old address warned');
    assert.equal(
      (await send(request(app), 'post', '/auth/confirm-email-change', { token })).status,
      200
    );
    const u = await prisma.user.findUnique({ where: { id: me.id } });
    assert.equal(u?.email, newEmail);
    assert.ok(u?.emailVerifiedAt);
    assert.equal(
      (await send(request(app), 'post', '/auth/confirm-email-change', { token })).status,
      400
    );
    me.email = newEmail;
  });

  it('stores preferences with defaults and rejects unknown keys', async () => {
    const d = (await me.agent.get('/account/preferences')).body.data;
    assert.equal(d.notifications.live.inApp, true);
    assert.equal(d.playback.quality, 'auto');
    const upd = await send(me.agent, 'patch', '/account/preferences', {
      notifications: { live: { email: true } },
      playback: { quality: '480p' }
    });
    assert.equal(upd.body.data.notifications.live.email, true);
    assert.equal(upd.body.data.notifications.live.inApp, true, 'merged, not replaced');
    assert.equal(upd.body.data.playback.quality, '480p');
    assert.equal((await send(me.agent, 'patch', '/account/preferences', { nope: 1 })).status, 400);
    assert.equal(
      (await send(me.agent, 'patch', '/account/preferences', { playback: { quality: '4k' } }))
        .status,
      400
    );
  });

  it('respects per-channel bells and live preferences when a channel goes live', async () => {
    await send(me.agent, 'put', `/users/${creator.name}/follow`);
    await send(other.agent, 'put', `/users/${creator.name}/follow`);
    assert.equal(
      (await send(me.agent, 'patch', `/users/${creator.name}/follow`, { notify: false })).status,
      200
    );
    const following = (await me.agent.get('/users/me/following')).body.data.following;
    assert.equal(following[0].notify, false);
    await send(other.agent, 'patch', '/account/preferences', {
      notifications: { live: { inApp: false } }
    });
    const s = await prisma.stream.create({
      data: { userId: creator.id, title: 'bell test', status: 'LIVE', visibility: 'PUBLIC' }
    });
    assert.equal(await onStreamLive(s.id), 0, 'bell off + in-app off: nobody notified');
    await send(me.agent, 'patch', `/users/${creator.name}/follow`, { notify: true });
    const s2 = await prisma.stream.create({
      data: { userId: creator.id, title: 'bell test 2', status: 'LIVE', visibility: 'PUBLIC' }
    });
    assert.equal(await onStreamLive(s2.id), 1);
    assert.equal(
      (await send(other.agent, 'patch', `/users/${me.name}/follow`, { notify: true })).status,
      404,
      'not following'
    );
  });

  it('blocks: removes their follow, stops them following, unblock restores', async () => {
    await send(other.agent, 'put', `/users/${me.name}/follow`);
    const res = await send(me.agent, 'put', `/account/blocks/${other.name}`);
    assert.equal(res.body.data.blocks[0].username, other.name);
    assert.equal(
      await prisma.follow.count({ where: { followerId: other.id, followingId: me.id } }),
      0
    );
    assert.equal((await send(other.agent, 'put', `/users/${me.name}/follow`)).status, 403);
    assert.equal((await send(me.agent, 'put', `/account/blocks/${me.name}`)).status, 400);
    await send(me.agent, 'delete', `/account/blocks/${other.name}`);
    assert.equal((await send(other.agent, 'put', `/users/${me.name}/follow`)).status, 200);
  });

  it('skips watch history while it is paused', async () => {
    const s = await prisma.stream.create({
      data: { userId: creator.id, title: 'h', status: 'ENDED' }
    });
    const r = await prisma.recording.create({
      data: { streamId: s.id, userId: creator.id, status: 'READY', durationSeconds: 60 }
    });
    await send(me.agent, 'patch', '/account/preferences', { privacy: { historyPaused: true } });
    await send(me.agent, 'post', `/recordings/${r.id}/watch`);
    assert.equal(await prisma.watchHistory.count({ where: { userId: me.id } }), 0);
    await send(me.agent, 'patch', '/account/preferences', { privacy: { historyPaused: false } });
    await send(me.agent, 'post', `/recordings/${r.id}/watch`);
    assert.equal(await prisma.watchHistory.count({ where: { userId: me.id } }), 1);
  });

  it('saves profile links and shows them on the channel', async () => {
    const bad = await send(me.agent, 'patch', '/account/profile', {
      links: [{ label: 'x', url: 'javascript:alert(1)' }]
    });
    assert.equal(bad.status, 400);
    const ok = await send(me.agent, 'patch', '/account/profile', {
      links: [{ label: 'Website', url: 'https://example.com' }]
    });
    assert.deepEqual(ok.body.data.user.links, [{ label: 'Website', url: 'https://example.com' }]);
    const channel = await request(app).get(`/users/${me.name}`);
    assert.deepEqual(channel.body.data.links, [{ label: 'Website', url: 'https://example.com' }]);
  });

  it('exports all data as a JSON download', async () => {
    const res = await me.agent.get('/account/export');
    assert.equal(res.status, 200);
    assert.match(res.headers['content-disposition'], /attachment; filename="streamline-data-/);
    const data = JSON.parse(res.text);
    assert.equal(data.account.username, me.name);
    assert.ok(data.following.some((f: { channel: string }) => f.channel === creator.name));
    assert.equal(data.preferences.playback.quality, '480p');
    assert.ok(Array.isArray(data.sessions));
    assert.equal(data.account.passwordHash, undefined, 'no secrets');
  });

  it('deletes the account only with the right password', async () => {
    assert.equal((await send(other.agent, 'delete', '/account', {})).status, 400);
    assert.equal((await send(other.agent, 'delete', '/account', { password: 'nope' })).status, 400);
    assert.equal(
      (await send(other.agent, 'delete', '/account', { password: PASSWORD })).status,
      200
    );
    assert.equal(await prisma.user.count({ where: { id: other.id } }), 0);
  });
});
