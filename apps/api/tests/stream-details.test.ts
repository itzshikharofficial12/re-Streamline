import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';
import { recordingsService } from '../src/modules/recordings/recordings.service.js';

const ORIGIN = 'http://localhost:3000';
// 1x1 PNG
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

describe('Stream details (YouTube-style fields) and custom thumbnails', () => {
  const app = createApp();
  const name = `sd_${Date.now().toString().slice(-8)}`;
  const agent = request.agent(app);
  let id = '';
  const send = (method: 'post' | 'patch' | 'delete', url: string, body?: object) =>
    agent[method](url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);

  before(async () => {
    await send('post', '/auth/signup', {
      email: `${name}@streamline.live`,
      username: name,
      password: 'SuperSecurePassword123!'
    });
  });
  after(async () => {
    await prisma.user.deleteMany({ where: { username: name } });
  });

  it('creates a stream with language, schedule, audience, replay and promotion settings', async () => {
    const at = new Date(Date.now() + 2 * 86400_000).toISOString();
    const res = await send('post', '/streams', {
      title: 'Full details',
      description: 'All the fields',
      tags: ['webrtc'],
      visibility: 'UNLISTED',
      language: 'hi',
      scheduledFor: at,
      isMature: true,
      recordReplay: false,
      paidPromotion: true
    });
    assert.equal(res.status, 201);
    const s = res.body.data.stream;
    id = s.id;
    assert.equal(s.language, 'hi');
    assert.equal(new Date(s.scheduledFor).toISOString(), at);
    assert.equal(s.isMature, true);
    assert.equal(s.recordReplay, false);
    assert.equal(s.paidPromotion, true);
    assert.equal(s.hasCustomThumbnail, false);
  });

  it('defaults are sensible and invalid input is rejected', async () => {
    const res = await send('post', '/streams', { title: 'Defaults' });
    const s = res.body.data.stream;
    assert.deepEqual(
      [s.language, s.scheduledFor, s.isMature, s.recordReplay, s.paidPromotion],
      [null, null, false, true, false]
    );
    const past = await send('post', '/streams', {
      title: 'x',
      scheduledFor: new Date(Date.now() - 86400_000).toISOString()
    });
    assert.equal(past.body.error.code, 'INVALID_SCHEDULE');
    assert.equal(
      (await send('post', '/streams', { title: 'x', language: 'not a lang!' })).status,
      400
    );
    const cleared = await send('patch', `/streams/${id}`, { scheduledFor: null, language: null });
    assert.equal(cleared.body.data.stream.scheduledFor, null);
  });

  it('uploads, serves and removes a custom thumbnail (owner only)', async () => {
    const up = await agent
      .put(`/streams/${id}/thumbnail`)
      .set('Origin', ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Content-Type', 'image/png')
      .send(PNG);
    assert.equal(up.status, 200);
    assert.equal(up.body.data.stream.hasCustomThumbnail, true);
    assert.match(up.body.data.stream.thumbnailUrl, /\/img\/thumbnails\/custom-/);
    const bad = await agent
      .put(`/streams/${id}/thumbnail`)
      .set('Origin', ORIGIN)
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Content-Type', 'image/png')
      .send(Buffer.from('not an image'));
    assert.equal(bad.body.error.code, 'INVALID_IMAGE');
    const anon = await request(app)
      .put(`/streams/${id}/thumbnail`)
      .set('Origin', ORIGIN)
      .set('Content-Type', 'image/png')
      .send(PNG);
    assert.equal(anon.status, 401);
    const del = await send('delete', `/streams/${id}/thumbnail`);
    assert.equal(del.body.data.stream.hasCustomThumbnail, false);
  });

  it('does not start a recording when replays are turned off', async () => {
    await prisma.stream.update({ where: { id }, data: { status: 'LIVE', startedAt: new Date() } });
    assert.equal(await recordingsService.startForUser(name), null);
    await prisma.stream.update({ where: { id }, data: { recordReplay: true } });
    assert.ok(await recordingsService.startForUser(name), 'records once replays are on');
    await prisma.stream.update({ where: { id }, data: { status: 'ENDED' } });
  });
});
