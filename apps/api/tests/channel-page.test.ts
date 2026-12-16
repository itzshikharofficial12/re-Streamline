import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';
import { closeRedis } from '../src/lib/redis.js';

const ORIGIN = 'http://localhost:3000';
// 1x1 transparent PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  'base64'
);

describe('Channel page: stats, categories, liked replays, banner, replay sort/search', () => {
  const app = createApp();
  const sfx = Date.now().toString().slice(-8);
  const mk = (n: string) => ({ name: `cp_${n}_${sfx}`, agent: request.agent(app), id: '' });
  const owner = mk('own');
  const fan = mk('fan');
  const catSlug = `cp-cat-${sfx}`;
  const recs: string[] = [];
  const send = (a: request.Agent, method: 'put' | 'delete' | 'patch', url: string, body?: object) =>
    a[method](url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);

  before(async () => {
    for (const u of [owner, fan]) {
      const res = await u.agent
        .post('/auth/signup')
        .set('Origin', ORIGIN)
        .set('X-Requested-With', 'XMLHttpRequest')
        .send({
          email: `${u.name}@streamline.live`,
          username: u.name,
          password: 'SuperSecurePassword123!'
        });
      assert.equal(res.status, 201);
      u.id = res.body.data.user.id;
    }
    const cat = await prisma.category.create({ data: { name: `CP ${sfx}`, slug: catSlug } });
    const specs = [
      ['Alpha intro', 5, 600],
      ['Beta deep dive', 50, 1200],
      ['Gamma recap', 20, 300]
    ] as const;
    for (const [i, [title, views, dur]] of specs.entries()) {
      const s = await prisma.stream.create({
        data: {
          userId: owner.id,
          title,
          status: 'ENDED',
          visibility: 'PUBLIC',
          categoryId: cat.id,
          startedAt: new Date(Date.now() - (3 - i) * 86400_000)
        }
      });
      const r = await prisma.recording.create({
        data: {
          streamId: s.id,
          userId: owner.id,
          status: 'READY',
          durationSeconds: dur,
          viewCount: views,
          startedAt: new Date(Date.now() - (3 - i) * 86400_000)
        }
      });
      recs.push(r.id);
    }
    // fan likes two replays; owner likes one
    await prisma.recordingLike.createMany({
      data: [
        { userId: fan.id, recordingId: recs[0] },
        { userId: fan.id, recordingId: recs[1] },
        { userId: owner.id, recordingId: recs[2] }
      ]
    });
  });

  after(async () => {
    await prisma.user.deleteMany({ where: { username: { in: [owner.name, fan.name] } } });
    await prisma.category.deleteMany({ where: { slug: catSlug } });
    await closeRedis();
  });

  it('returns channel stats and top categories', async () => {
    const c = (await request(app).get(`/users/${owner.name}`)).body.data;
    assert.equal(c.stats.replays, 3);
    assert.equal(c.stats.totalViews, 75);
    assert.equal(c.stats.totalLikes, 3);
    assert.equal(c.stats.streamedSeconds, 2100);
    assert.deepEqual(c.topCategories, [{ slug: catSlug, name: `CP ${sfx}`, count: 3 }]);
    assert.equal(c.isStaff, false);
    assert.equal(c.likesVisible, false, 'private by default to others');
    assert.equal((await owner.agent.get(`/users/${owner.name}`)).body.data.likesVisible, true);
  });

  it('keeps liked replays private unless the owner shares them', async () => {
    assert.equal((await request(app).get(`/users/${fan.name}/likes`)).status, 403);
    const mine = await fan.agent.get(`/users/${fan.name}/likes`);
    assert.deepEqual(
      mine.body.data.recordings.map((r: { id: string }) => r.id).sort(),
      [recs[0], recs[1]].sort()
    );
    await send(fan.agent, 'patch', '/account/preferences', { privacy: { showLikes: true } });
    const pub = await request(app).get(`/users/${fan.name}/likes`);
    assert.equal(pub.status, 200);
    assert.equal(pub.body.data.recordings.length, 2);
    assert.equal((await request(app).get(`/users/${fan.name}`)).body.data.likesVisible, true);
    // hidden replays drop out
    await prisma.recording.update({ where: { id: recs[0] }, data: { published: false } });
    assert.equal(
      (await request(app).get(`/users/${fan.name}/likes`)).body.data.recordings.length,
      1
    );
    await prisma.recording.update({ where: { id: recs[0] }, data: { published: true } });
  });

  it('sorts and searches a channel’s replays', async () => {
    const popular = await request(app).get(`/recordings?creator=${owner.name}&sort=popular`);
    assert.deepEqual(
      popular.body.data.recordings.map((r: { title: string }) => r.title),
      ['Beta deep dive', 'Gamma recap', 'Alpha intro']
    );
    const oldest = await request(app).get(`/recordings?creator=${owner.name}&sort=oldest`);
    assert.equal(oldest.body.data.recordings[0].title, 'Alpha intro');
    const q = await request(app).get(`/recordings?creator=${owner.name}&q=deep`);
    assert.deepEqual(
      q.body.data.recordings.map((r: { title: string }) => r.title),
      ['Beta deep dive']
    );
    const both = await request(app).get(`/recordings?category=${catSlug}&q=recap`);
    assert.equal(both.body.data.recordings.length, 1, 'category and search combine');
  });

  it('uploads and removes a channel banner', async () => {
    const up = await owner.agent
      .put('/account/banner')
      .set('Origin', ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Content-Type', 'image/png')
      .send(PNG);
    assert.equal(up.status, 200);
    assert.match(up.body.data.user.bannerUrl, /\/img\/banners\/.+\.png$/);
    assert.equal(
      (await request(app).get(`/users/${owner.name}`)).body.data.bannerUrl,
      up.body.data.user.bannerUrl
    );
    const bad = await owner.agent
      .put('/account/banner')
      .set('Origin', ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Content-Type', 'image/png')
      .send(Buffer.from('not an image'));
    assert.equal(bad.status, 400);
    const del = await send(owner.agent, 'delete', '/account/banner');
    assert.equal(del.body.data.user.bannerUrl, null);
  });
});
