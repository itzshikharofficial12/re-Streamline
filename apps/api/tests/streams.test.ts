import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '@streamline/database';
import { hashStreamKey } from '../src/modules/streams/streams.service.js';
import { closeRedis } from '../src/lib/redis.js';

const ORIGIN = 'http://localhost:3000';

describe('Streams API Integration Tests', () => {
  const app = createApp();
  const id = Date.now();
  const owner = request.agent(app);
  const other = request.agent(app);
  const anon = request(app);
  let streamId = '';
  let privateId = '';
  let categoryId = '';

  const post = (a: request.Agent, url: string, body?: object) =>
    a.post(url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);
  const patch = (a: request.Agent, url: string, body: object) =>
    a.patch(url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);
  const del = (a: request.Agent, url: string) =>
    a.delete(url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest');

  before(async () => {
    for (const [agent, name] of [
      [owner, 'owner'],
      [other, 'other']
    ] as const) {
      const res = await post(agent, '/auth/signup', {
        email: `streams_${name}_${id}@streamline.live`,
        username: `streams_${name}_${id}`,
        password: 'SuperSecurePassword123!'
      });
      assert.equal(res.status, 201);
    }
  });

  after(async () => {
    await closeRedis();
    await prisma.user.deleteMany({ where: { email: { contains: `streams_` + 'owner_' + id } } });
    await prisma.user.deleteMany({ where: { email: { contains: `streams_` + 'other_' + id } } });
  });

  it('GET /categories — returns the seeded categories', async () => {
    const res = await anon.get('/categories');
    assert.equal(res.status, 200);
    const slugs = res.body.data.categories.map((c: { slug: string }) => c.slug);
    assert.ok(slugs.includes('tech') && slugs.includes('gaming'));
    categoryId = res.body.data.categories.find((c: { slug: string }) => c.slug === 'tech').id;
  });

  it('POST /streams — requires authentication', async () => {
    const res = await post(anon as unknown as request.Agent, '/streams', { title: 'x' });
    assert.equal(res.status, 401);
  });

  it('POST /streams — creates an OFFLINE stream owned by the caller', async () => {
    const res = await post(owner, '/streams', {
      title: '  My first stream  ',
      description: 'hello',
      categoryId,
      tags: ['TypeScript', 'webrtc', 'typescript']
    });
    assert.equal(res.status, 201);
    const s = res.body.data.stream;
    streamId = s.id;
    assert.equal(s.title, 'My first stream');
    assert.equal(s.status, 'OFFLINE');
    assert.equal(s.visibility, 'PUBLIC');
    assert.deepEqual(s.tags, ['typescript', 'webrtc']); // normalised + de-duplicated
    assert.equal(s.category.slug, 'tech');
    assert.equal(s.creator.username, `streams_owner_${id}`);
  });

  it('POST /streams — rejects invalid input with 400', async () => {
    const empty = await post(owner, '/streams', { title: '   ' });
    assert.equal(empty.status, 400);
    assert.equal(empty.body.error.code, 'VALIDATION_ERROR');
    const badTag = await post(owner, '/streams', { title: 'ok', tags: ['bad tag!'] });
    assert.equal(badTag.status, 400);
    const badCat = await post(owner, '/streams', {
      title: 'ok',
      categoryId: '00000000-0000-4000-8000-000000000000'
    });
    assert.equal(badCat.status, 400);
    assert.equal(badCat.body.error.code, 'INVALID_CATEGORY');
  });

  it('GET /streams — hides never-broadcast (OFFLINE) streams by default', async () => {
    const res = await anon.get('/streams').query({ q: 'My first stream' });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.streams.length, 0);
  });

  it('GET /streams?status=OFFLINE — filters by status, category, tag and text', async () => {
    const res = await anon
      .get('/streams')
      .query({ status: 'OFFLINE', category: 'tech', tag: 'webrtc', q: 'first stream' });
    assert.equal(res.status, 200);
    assert.ok(res.body.data.streams.some((s: { id: string }) => s.id === streamId));
    assert.equal(res.body.data.page, 1);
  });

  it('GET /streams — rejects bad query params with 400', async () => {
    const res = await anon.get('/streams').query({ limit: 500 });
    assert.equal(res.status, 400);
  });

  it('GET /streams/:id — public streams are visible to anonymous users', async () => {
    const res = await anon.get(`/streams/${streamId}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.stream.id, streamId);
  });

  it('PRIVATE streams are visible only to their owner (404 for others)', async () => {
    const created = await post(owner, '/streams', { title: 'secret', visibility: 'PRIVATE' });
    privateId = created.body.data.stream.id;
    assert.equal((await anon.get(`/streams/${privateId}`)).status, 404);
    assert.equal((await other.get(`/streams/${privateId}`)).status, 404);
    assert.equal((await owner.get(`/streams/${privateId}`)).status, 200);
    const status = await anon.get('/streams').query({ status: 'OFFLINE', q: 'secret' });
    assert.equal(status.body.data.streams.length, 0);
  });

  it('GET /streams/me — returns only the caller’s streams', async () => {
    const mine = await owner.get('/streams/me');
    assert.equal(mine.status, 200);
    assert.equal(mine.body.data.streams.length, 2);
    const theirs = await other.get('/streams/me');
    assert.equal(theirs.body.data.streams.length, 0);
  });

  it('PATCH /streams/:id — owner can update; others get 403', async () => {
    const forbidden = await patch(other, `/streams/${streamId}`, { title: 'hijack' });
    assert.equal(forbidden.status, 403);
    const ok = await patch(owner, `/streams/${streamId}`, {
      title: 'Renamed',
      visibility: 'UNLISTED',
      description: null
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.stream.title, 'Renamed');
    assert.equal(ok.body.data.stream.visibility, 'UNLISTED');
    assert.equal(ok.body.data.stream.description, null);
    const empty = await patch(owner, `/streams/${streamId}`, {});
    assert.equal(empty.status, 400);
  });

  it('DELETE /streams/:id — blocks non-owners and live streams, allows owner', async () => {
    assert.equal((await del(other, `/streams/${privateId}`)).status, 403);
    await prisma.stream.update({ where: { id: privateId }, data: { status: 'LIVE' } });
    const live = await del(owner, `/streams/${privateId}`);
    assert.equal(live.status, 409);
    assert.equal(live.body.error.code, 'STREAM_LIVE');
    await prisma.stream.update({ where: { id: privateId }, data: { status: 'ENDED' } });
    assert.equal((await del(owner, `/streams/${privateId}`)).status, 204);
    assert.equal((await owner.get(`/streams/${privateId}`)).status, 404);
  });

  it('LIVE public streams appear in the default discovery listing', async () => {
    await patch(owner, `/streams/${streamId}`, { visibility: 'PUBLIC' });
    await prisma.stream.update({
      where: { id: streamId },
      data: { status: 'LIVE', startedAt: new Date() }
    });
    const res = await anon.get('/streams').query({ q: 'Renamed' });
    assert.ok(res.body.data.streams.some((s: { id: string }) => s.id === streamId));
  });

  describe('stream keys', () => {
    let firstKey = '';

    it('requires authentication', async () => {
      assert.equal((await anon.get('/stream-key')).status, 401);
    });

    it('reports no key before one is created', async () => {
      const res = await owner.get('/stream-key');
      assert.equal(res.status, 200);
      assert.equal(res.body.data.exists, false);
    });

    it('POST /stream-key/rotate — issues a key once and stores only its hash', async () => {
      const res = await post(owner, '/stream-key/rotate');
      assert.equal(res.status, 201);
      assert.equal(res.headers['cache-control'], 'no-store');
      firstKey = res.body.data.key;
      assert.match(firstKey, /^sk_[A-Za-z0-9_-]{32}$/);
      assert.equal(res.body.data.prefix, firstKey.slice(0, 8));

      const row = await prisma.streamKey.findFirst({ where: { keyHash: hashStreamKey(firstKey) } });
      assert.ok(row, 'hash of the key must be stored');
      assert.equal(JSON.stringify(row).includes(firstKey), false, 'plaintext must not be stored');
    });

    it('GET /stream-key — never returns the key itself', async () => {
      const res = await owner.get('/stream-key');
      assert.equal(res.body.data.exists, true);
      assert.equal(res.body.data.key, undefined);
      assert.equal(res.body.data.prefix, firstKey.slice(0, 8));
    });

    it('rotating invalidates the previous key', async () => {
      const res = await post(owner, '/stream-key/rotate');
      assert.equal(res.status, 201);
      assert.notEqual(res.body.data.key, firstKey);
      assert.ok(res.body.data.rotatedAt);
      const old = await prisma.streamKey.findUnique({
        where: { keyHash: hashStreamKey(firstKey) }
      });
      assert.equal(old, null);
      assert.equal(
        await prisma.streamKey.count({ where: { user: { username: `streams_owner_${id}` } } }),
        1
      );
    });
  });
});
