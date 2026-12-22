import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '@streamline/database';
import { config } from '../src/config/env.js';
import { syncStreams } from '../src/modules/media/media.sync.js';
import { closeRedis, getRedis, waitForRedis } from '../src/lib/redis.js';
import { ladderKey } from '../src/modules/media/ladder.state.js';

const ORIGIN = 'http://localhost:3000';
const SECRET = config.media.authSecret;

describe('Media: go-live, publish auth and stream sync', () => {
  const app = createApp();
  const id = Date.now();
  const owner = request.agent(app);
  const other = request.agent(app);
  const ownerName = `media_owner_${id}`;
  const otherName = `media_other_${id}`;
  let streamId = '';
  let secondStreamId = '';
  let key = '';
  let token = '';

  const post = (a: request.Agent, url: string, body?: object) =>
    a.post(url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);
  const mediaAuth = (body: object, secret: string | null = SECRET) =>
    request(app)
      .post(`/internal/media/auth${secret === null ? '' : `?secret=${secret}`}`)
      .send(body);

  before(async () => {
    for (const [agent, name] of [
      [owner, ownerName],
      [other, otherName]
    ] as const) {
      const res = await post(agent, '/auth/signup', {
        email: `${name}@streamline.live`,
        username: name,
        password: 'SuperSecurePassword123!'
      });
      assert.equal(res.status, 201);
    }
    streamId = (await post(owner, '/streams', { title: 'Media test' })).body.data.stream.id;
    secondStreamId = (await post(owner, '/streams', { title: 'Second' })).body.data.stream.id;
    key = (await post(owner, '/stream-key/rotate')).body.data.key;
  });

  after(async () => {
    await getRedis()
      .del(ladderKey(ownerName))
      .catch(() => undefined);
    await prisma.user.deleteMany({ where: { username: { in: [ownerName, otherName] } } });
    await closeRedis();
  });

  it('go-live — requires auth and ownership', async () => {
    assert.equal((await request(app).post(`/streams/${streamId}/go-live`)).status, 401);
    assert.equal((await post(other, `/streams/${streamId}/go-live`)).status, 403);
  });

  it('publish auth is denied before the creator presses Go live', async () => {
    const res = await mediaAuth({ action: 'publish', path: `live/${ownerName}`, password: key });
    assert.equal(res.status, 401);
  });

  it('go-live — arms the stream and returns WHIP/RTMP details plus a token', async () => {
    const res = await post(owner, `/streams/${streamId}/go-live`);
    assert.equal(res.status, 200);
    assert.equal(res.headers['cache-control'], 'no-store');
    assert.equal(res.body.data.stream.status, 'STARTING');
    assert.equal(res.body.data.stream.playbackUrl, null); // not live until video arrives
    const p = res.body.data.publish;
    assert.equal(p.path, `live/${ownerName}`);
    assert.match(p.whipUrl, new RegExp(`/live/${ownerName}/whip$`));
    assert.match(p.rtmpUrl, new RegExp(`/live/${ownerName}$`));
    assert.equal(p.token.split('.').length, 3);
    token = p.token;
  });

  it('go-live — a second stream cannot be armed at the same time', async () => {
    const res = await post(owner, `/streams/${secondStreamId}/go-live`);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'ALREADY_LIVE');
  });

  it('go-live — is idempotent for the same stream (re-issues a token)', async () => {
    const res = await post(owner, `/streams/${streamId}/go-live`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.stream.status, 'STARTING');
  });

  it('media auth — rejects calls without the shared secret', async () => {
    const body = { action: 'publish', path: `live/${ownerName}`, password: key };
    assert.equal((await mediaAuth(body, null)).status, 401);
    assert.equal((await mediaAuth(body, 'wrong-secret')).status, 401);
  });

  it('media auth — accepts the stream key (OBS/RTMP) and records usage', async () => {
    const res = await mediaAuth({ action: 'publish', path: `live/${ownerName}`, password: key });
    assert.equal(res.status, 200);
    const row = await prisma.streamKey.findFirst({ where: { user: { username: ownerName } } });
    assert.ok(row?.lastUsedAt);
  });

  it('media auth — accepts the publish token (browser/WHIP)', async () => {
    // The stream key was just used, so the encoder owns the broadcast and the earlier tab
    // token is stale (publish sessions). Going live from the tab again issues a fresh one.
    const stale = await mediaAuth({ action: 'publish', path: `live/${ownerName}`, token });
    assert.equal(stale.status, 401);
    const live = await post(owner, `/streams/${streamId}/go-live`);
    assert.equal(live.status, 200);
    token = live.body.data.publish.token;
    const res = await mediaAuth({ action: 'publish', path: `live/${ownerName}`, token });
    assert.equal(res.status, 200);
  });

  it('media auth — rejects wrong key, garbage token, and other creators’ paths', async () => {
    const path = `live/${ownerName}`;
    assert.equal((await mediaAuth({ action: 'publish', path, password: 'sk_nope' })).status, 401);
    assert.equal((await mediaAuth({ action: 'publish', path, token: 'a.b.c' })).status, 401);
    assert.equal((await mediaAuth({ action: 'publish', path })).status, 401);
    // valid credentials, but someone else's path
    const stolen = await mediaAuth({ action: 'publish', path: `live/${otherName}`, password: key });
    assert.equal(stolen.status, 401);
    // paths outside live/<username>
    assert.equal(
      (await mediaAuth({ action: 'publish', path: 'other/x', password: key })).status,
      401
    );
    assert.equal((await mediaAuth({ action: 'api', path })).status, 401);
  });

  it('media auth — reads: RTSP always, HLS/WebRTC unless the broadcast is private', async () => {
    const path = `live/${otherName}`; // a different channel so the 10 s cache starts clean
    assert.equal((await mediaAuth({ action: 'read', path, protocol: 'hls' })).status, 200);
    assert.equal((await mediaAuth({ action: 'read', path: 'x/y', protocol: 'hls' })).status, 401);
    const s = await post(other, '/streams', { title: 'Private one', visibility: 'PRIVATE' });
    const privateId = s.body.data.stream.id;
    await prisma.stream.update({ where: { id: privateId }, data: { status: 'LIVE' } });
    const priv = `live/${otherName}x`; // uncached path for the same rule
    await prisma.user.update({
      where: { username: otherName },
      data: { username: `${otherName}x` }
    });
    try {
      assert.equal((await mediaAuth({ action: 'read', path: priv, protocol: 'hls' })).status, 401);
      assert.equal(
        (await mediaAuth({ action: 'read', path: priv, protocol: 'webrtc' })).status,
        401
      );
      assert.equal((await mediaAuth({ action: 'read', path: priv, protocol: 'rtsp' })).status, 200);
    } finally {
      await prisma.user.update({
        where: { username: `${otherName}x` },
        data: { username: otherName }
      });
      await prisma.stream.delete({ where: { id: privateId } });
    }
  });

  describe('sync (STARTING -> LIVE -> reconnect / ended)', () => {
    const path = () => ({ name: `live/${ownerName}`, ready: true });
    const t0 = new Date();
    const at = (ms: number) => () => new Date(t0.getTime() + ms);
    const grace = 15000;

    it('keeps STARTING while no video is arriving', async () => {
      const r = await syncStreams({
        streamIds: [streamId, secondStreamId],
        listPaths: async () => [],
        now: at(0),
        graceMs: grace
      });
      assert.equal(r.wentLive.length + r.ended.length, 0);
      const s = await prisma.stream.findUniqueOrThrow({ where: { id: streamId } });
      assert.equal(s.status, 'STARTING');
    });

    it('goes LIVE once the media server is receiving video', async () => {
      const r = await syncStreams({
        streamIds: [streamId, secondStreamId],
        listPaths: async () => [path()],
        now: at(1000),
        graceMs: grace
      });
      assert.ok(r.wentLive.includes(streamId));
      const res = await request(app).get(`/streams/${streamId}`);
      assert.equal(res.body.data.stream.status, 'LIVE');
      assert.equal(
        res.body.data.stream.playbackUrl,
        `${config.media.hlsUrl}/live/${ownerName}/index.m3u8`
      );
      assert.deepEqual(res.body.data.stream.qualities, ['source']);
    });

    it('serves the multi-quality ladder when the transcoder reports it ready', async () => {
      assert.ok(await waitForRedis(), 'Redis must be running for this test');
      await getRedis().set(
        ladderKey(ownerName),
        JSON.stringify({
          renditions: [
            { name: '720p', height: 720 },
            { name: '360p', height: 360 }
          ],
          startedAt: new Date().toISOString()
        }),
        'EX',
        30
      );
      const res = await request(app).get(`/streams/${streamId}`);
      assert.match(
        res.body.data.stream.playbackUrl,
        new RegExp(`^${config.media.hlsOriginUrl}/hls/\\d+/[\\w-]+/${ownerName}/master\\.m3u8$`)
      );
      assert.deepEqual(res.body.data.stream.qualities, ['720p', '360p']);

      const list = await request(app).get('/streams').query({ q: 'Media test', status: 'LIVE' });
      const listed = list.body.data.streams.find((s: { id: string }) => s.id === streamId);
      assert.deepEqual(listed.qualities, ['720p', '360p']);

      await getRedis().set(ladderKey(ownerName), 'not json', 'EX', 30);
      const bad = await request(app).get(`/streams/${streamId}`);
      assert.deepEqual(bad.body.data.stream.qualities, ['source'], 'malformed state is ignored');

      await getRedis().del(ladderKey(ownerName));
      const fallback = await request(app).get(`/streams/${streamId}`);
      assert.deepEqual(fallback.body.data.stream.qualities, ['source']);
      assert.match(fallback.body.data.stream.playbackUrl, /:8888\/live\/.+\/index\.m3u8$/);
    });

    it('tolerates a short disconnect and clears it on reconnect', async () => {
      await syncStreams({
        streamIds: [streamId, secondStreamId],
        listPaths: async () => [],
        now: at(2000),
        graceMs: grace
      });
      let s = await prisma.stream.findUniqueOrThrow({ where: { id: streamId } });
      assert.equal(s.status, 'LIVE');
      assert.ok(s.disconnectedAt);

      await syncStreams({
        streamIds: [streamId, secondStreamId],
        listPaths: async () => [],
        now: at(2000 + grace - 1),
        graceMs: grace
      });
      s = await prisma.stream.findUniqueOrThrow({ where: { id: streamId } });
      assert.equal(s.status, 'LIVE'); // still inside the grace window

      await syncStreams({
        streamIds: [streamId, secondStreamId],
        listPaths: async () => [path()],
        now: at(9000),
        graceMs: grace
      });
      s = await prisma.stream.findUniqueOrThrow({ where: { id: streamId } });
      assert.equal(s.status, 'LIVE');
      assert.equal(s.disconnectedAt, null);
    });

    it('ends the stream when the publisher stays away past the grace period', async () => {
      await syncStreams({
        streamIds: [streamId, secondStreamId],
        listPaths: async () => [],
        now: at(10000),
        graceMs: grace
      });
      const r = await syncStreams({
        streamIds: [streamId, secondStreamId],
        listPaths: async () => [],
        now: at(10000 + grace),
        graceMs: grace
      });
      assert.ok(r.ended.includes(streamId));
      const s = await prisma.stream.findUniqueOrThrow({ where: { id: streamId } });
      assert.equal(s.status, 'ENDED');
      assert.ok(s.endedAt);
    });

    it('publish auth is denied again once the stream has ended', async () => {
      const res = await mediaAuth({ action: 'publish', path: `live/${ownerName}`, password: key });
      assert.equal(res.status, 401);
    });

    it('returns a never-started STARTING stream to OFFLINE after the timeout', async () => {
      await post(owner, `/streams/${secondStreamId}/go-live`);
      const r = await syncStreams({
        streamIds: [streamId, secondStreamId],
        listPaths: async () => [],
        now: () => new Date(Date.now() + 11 * 60 * 1000),
        startTimeoutMs: 10 * 60 * 1000
      });
      assert.ok(r.expired.includes(secondStreamId));
      const s = await prisma.stream.findUniqueOrThrow({ where: { id: secondStreamId } });
      assert.equal(s.status, 'OFFLINE');
    });
  });

  it('end — stops a broadcast; refuses when not broadcasting', async () => {
    const goLive = await post(owner, `/streams/${streamId}/go-live`);
    assert.equal(goLive.status, 200); // an ENDED stream can broadcast again
    const end = await post(owner, `/streams/${streamId}/end`);
    assert.equal(end.status, 200);
    assert.equal(end.body.data.stream.status, 'OFFLINE'); // never reached LIVE this time
    const again = await post(owner, `/streams/${streamId}/end`);
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, 'NOT_LIVE');
    assert.equal((await post(other, `/streams/${streamId}/end`)).status, 403);
  });
});
