import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';
import { closeRedis, getRedis, waitForRedis } from '../src/lib/redis.js';

const ORIGIN = 'http://localhost:3000';

describe('Replay viewer: details, views, likes, resume, chat replay, related', () => {
  const app = createApp();
  const sfx = Date.now().toString().slice(-8);
  const mk = (n: string) => ({ name: `vv_${n}_${sfx}`, agent: request.agent(app), id: '' });
  const creator = mk('c');
  const viewer = mk('v');
  const mod = mk('m');
  let rec = '';
  let other = '';
  const catSlug = `vv-cat-${sfx}`;
  const send = (
    a: request.Agent | ReturnType<typeof request>,
    method: 'post' | 'put' | 'delete',
    url: string,
    body?: object
  ) => a[method](url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);

  before(async () => {
    assert.ok(await waitForRedis());
    for (const u of [creator, viewer, mod]) {
      const res = await send(u.agent, 'post', '/auth/signup', {
        email: `${u.name}@streamline.live`,
        username: u.name,
        password: 'SuperSecurePassword123!'
      });
      assert.equal(res.status, 201);
      u.id = res.body.data.user.id;
    }
    await prisma.channelModerator.create({ data: { channelId: creator.id, userId: mod.id } });
    const cat = await prisma.category.create({ data: { name: `VV ${sfx}`, slug: catSlug } });
    const start = new Date(Date.now() - 3600_000);
    const s = await prisma.stream.create({
      data: {
        userId: creator.id,
        title: 'vv main',
        status: 'ENDED',
        description: 'All about testing',
        tags: ['testing', 'replay'],
        language: 'en',
        peakViewers: 42,
        categoryId: cat.id
      }
    });
    rec = (
      await prisma.recording.create({
        data: {
          streamId: s.id,
          userId: creator.id,
          status: 'READY',
          durationSeconds: 600,
          startedAt: start,
          endedAt: new Date(start.getTime() + 600_000)
        }
      })
    ).id;
    const s2 = await prisma.stream.create({
      data: { userId: viewer.id, title: 'vv other', status: 'ENDED', categoryId: cat.id }
    });
    other = (
      await prisma.recording.create({
        data: { streamId: s2.id, userId: viewer.id, status: 'READY', durationSeconds: 60 }
      })
    ).id;
    const msg = (userId: string, sec: number, body: string, extra = {}) =>
      prisma.chatMessage.create({
        data: {
          id: crypto.randomUUID(),
          streamId: s.id,
          userId,
          body,
          createdAt: new Date(start.getTime() + sec * 1000),
          ...extra
        }
      });
    await msg(viewer.id, 5, 'first!');
    await msg(creator.id, 12, 'welcome everyone');
    await msg(mod.id, 30, 'be nice');
    await msg(viewer.id, 40, 'deleted one', { deletedAt: new Date() });
    await msg(viewer.id, 45, 'held one', { held: true, heldReason: 'Profanity' });
    await msg(viewer.id, 300, 'later');
  });

  after(async () => {
    await prisma.user.deleteMany({
      where: { username: { in: [creator.name, viewer.name, mod.name] } }
    });
    await prisma.category.deleteMany({ where: { slug: catSlug } });
    await closeRedis();
  });

  it('returns stream details, counts and the viewer state', async () => {
    const anon = await request(app).get(`/recordings/${rec}`);
    assert.equal(anon.body.data.viewer, null);
    const r = anon.body.data.recording;
    assert.equal(r.description, 'All about testing');
    assert.deepEqual(r.tags, ['testing', 'replay']);
    assert.equal(r.language, 'en');
    assert.equal(r.peakViewers, 42);
    assert.equal(r.viewCount, 0);
    assert.equal(r.likeCount, 0);
    const me = await viewer.agent.get(`/recordings/${rec}`);
    assert.deepEqual(me.body.data.viewer, { liked: false, resumeAt: null });
  });

  it('counts a view once per viewer per 6 hours', async () => {
    await getRedis().del(`view:${rec}:${viewer.id}`);
    const a = await send(viewer.agent, 'post', `/recordings/${rec}/view`);
    const b = await send(viewer.agent, 'post', `/recordings/${rec}/view`);
    assert.equal(a.body.data.viewCount, 1);
    assert.equal(b.body.data.viewCount, 1, 'deduplicated');
    const anon = await send(request(app), 'post', `/recordings/${rec}/view`);
    assert.equal(anon.body.data.viewCount, 2, 'anonymous viewers count by IP');
  });

  it('likes and unlikes', async () => {
    assert.equal((await send(request(app), 'put', `/recordings/${rec}/like`)).status, 401);
    const like = await send(viewer.agent, 'put', `/recordings/${rec}/like`);
    assert.deepEqual(like.body.data, { liked: true, likeCount: 1 });
    assert.equal(
      (await send(viewer.agent, 'put', `/recordings/${rec}/like`)).body.data.likeCount,
      1,
      'idempotent'
    );
    assert.equal((await viewer.agent.get(`/recordings/${rec}`)).body.data.viewer.liked, true);
    assert.deepEqual((await send(viewer.agent, 'delete', `/recordings/${rec}/like`)).body.data, {
      liked: false,
      likeCount: 0
    });
  });

  it('remembers where you stopped (ignoring the very start and end)', async () => {
    await send(viewer.agent, 'post', `/recordings/${rec}/watch`, { progressSeconds: 125.6 });
    assert.equal((await viewer.agent.get(`/recordings/${rec}`)).body.data.viewer.resumeAt, 126);
    await send(viewer.agent, 'post', `/recordings/${rec}/watch`, { progressSeconds: 595 });
    assert.equal((await viewer.agent.get(`/recordings/${rec}`)).body.data.viewer.resumeAt, null);
    await send(viewer.agent, 'post', `/recordings/${rec}/watch`, { progressSeconds: 4 });
    assert.equal((await viewer.agent.get(`/recordings/${rec}`)).body.data.viewer.resumeAt, null);
  });

  it('replays chat timed to the recording, with roles, without removed or held messages', async () => {
    const page = (await request(app).get(`/recordings/${rec}/chat`)).body.data;
    assert.equal(page.total, 4);
    assert.deepEqual(
      page.messages.map((m: { body: string; offsetSeconds: number; user: { role: string } }) => [
        m.body,
        m.offsetSeconds,
        m.user.role
      ]),
      [
        ['first!', 5, 'viewer'],
        ['welcome everyone', 12, 'owner'],
        ['be nice', 30, 'moderator'],
        ['later', 300, 'viewer']
      ]
    );
    const paged = (await request(app).get(`/recordings/${rec}/chat?from=10&limit=1`)).body.data;
    assert.equal(paged.messages[0].body, 'welcome everyone');
    assert.equal(paged.nextFrom, 30);
  });

  it('lists related replays by category, excluding the current one', async () => {
    const res = await request(app).get(`/recordings?category=${catSlug}&exclude=${rec}`);
    assert.deepEqual(
      res.body.data.recordings.map((r: { id: string }) => r.id),
      [other]
    );
  });
});
