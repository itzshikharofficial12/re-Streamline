import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';
import { closeRedis } from '../src/lib/redis.js';

const ORIGIN = 'http://localhost:3000';

describe('Watch history (recently watched replays)', () => {
  const app = createApp();
  const sfx = Date.now().toString().slice(-8);
  const creator = { name: `wh_c_${sfx}`, agent: request.agent(app), id: '' };
  const viewer = { name: `wh_v_${sfx}`, agent: request.agent(app), id: '' };
  const recs: string[] = [];
  const send = (a: request.Agent, method: 'post' | 'delete', url: string) =>
    a[method](url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send();

  before(async () => {
    for (const u of [creator, viewer]) {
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
    for (const [title, published] of [
      ['wh one', true],
      ['wh two', true],
      ['wh hidden', false]
    ] as const) {
      const s = await prisma.stream.create({
        data: { userId: creator.id, title, status: 'ENDED' }
      });
      const r = await prisma.recording.create({
        data: {
          streamId: s.id,
          userId: creator.id,
          status: 'READY',
          published,
          durationSeconds: 60
        }
      });
      recs.push(r.id);
    }
  });

  after(async () => {
    await prisma.user.deleteMany({ where: { username: { in: [creator.name, viewer.name] } } });
    await closeRedis();
  });

  it('needs a session and starts empty for a new account', async () => {
    assert.equal((await request(app).get('/recordings/history')).status, 401);
    const res = await viewer.agent.get('/recordings/history');
    assert.deepEqual(res.body.data.recordings, []);
  });

  it('lists replays the user played, most recent first', async () => {
    assert.equal((await send(viewer.agent, 'post', `/recordings/${recs[0]}/watch`)).status, 200);
    await new Promise((r) => setTimeout(r, 20));
    assert.equal((await send(viewer.agent, 'post', `/recordings/${recs[1]}/watch`)).status, 200);
    let list = (await viewer.agent.get('/recordings/history')).body.data.recordings;
    assert.deepEqual(
      list.map((r: { id: string }) => r.id),
      [recs[1], recs[0]]
    );
    await new Promise((r) => setTimeout(r, 20));
    await send(viewer.agent, 'post', `/recordings/${recs[0]}/watch`);
    list = (await viewer.agent.get('/recordings/history?limit=1')).body.data.recordings;
    assert.deepEqual(
      list.map((r: { id: string }) => r.id),
      [recs[0]],
      're-watching moves it to the top'
    );
    assert.equal(
      (await creator.agent.get('/recordings/history')).body.data.recordings.length,
      0,
      'history is per user'
    );
  });

  it('ignores replays the user cannot watch, and hides ones that became private', async () => {
    assert.equal((await send(viewer.agent, 'post', `/recordings/${recs[2]}/watch`)).status, 404);
    await prisma.recording.update({ where: { id: recs[1] }, data: { published: false } });
    const list = (await viewer.agent.get('/recordings/history')).body.data.recordings;
    assert.deepEqual(
      list.map((r: { id: string }) => r.id),
      [recs[0]]
    );
  });

  it('clears history', async () => {
    const res = await send(viewer.agent, 'delete', '/recordings/history');
    assert.equal(res.body.data.cleared, 2);
    assert.equal((await viewer.agent.get('/recordings/history')).body.data.recordings.length, 0);
  });
});
