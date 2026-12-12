import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '@streamline/database';
import { closeRedis, getRedis, waitForRedis } from '../src/lib/redis.js';
import { recordHeartbeat } from '../src/modules/viewers/viewers.service.js';
import { syncStreams } from '../src/modules/media/media.sync.js';
import { config } from '../src/config/env.js';

const ORIGIN = 'http://localhost:3000';
const uuid = () => crypto.randomUUID();

describe('Viewer counts, discovery ranking, reconnect state and follows', () => {
  const app = createApp();
  const id = Date.now().toString().slice(-8);
  const names = { alice: `vf_alice_${id}`, bob: `vf_bob_${id}`, carol: `vf_carol_${id}` };
  const alice = request.agent(app); // creator
  const bob = request.agent(app); // creator + viewer
  const carol = request.agent(app); // viewer
  const anon = request(app);
  let aliceStream = '';
  let bobStream = '';
  let privateStream = '';

  const send = (
    a: request.Agent | typeof anon,
    method: 'post' | 'put' | 'delete',
    url: string,
    body?: object
  ) => {
    const req = (a as request.Agent)[method](url);
    return req.set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);
  };
  const beat = (a: request.Agent | typeof anon, streamId: string, clientId = uuid()) =>
    send(a, 'post', `/streams/${streamId}/viewers/heartbeat`, { clientId });
  const makeLive = (streamId: string) =>
    prisma.stream.update({
      where: { id: streamId },
      data: { status: 'LIVE', startedAt: new Date(), disconnectedAt: null }
    });

  before(async () => {
    assert.ok(await waitForRedis(), 'Redis must be running for these tests');
    for (const [agent, name] of [
      [alice, names.alice],
      [bob, names.bob],
      [carol, names.carol]
    ] as const) {
      const res = await send(agent, 'post', '/auth/signup', {
        email: `${name}@streamline.live`,
        username: name,
        password: 'SuperSecurePassword123!'
      });
      assert.equal(res.status, 201);
    }
    aliceStream = (await send(alice, 'post', '/streams', { title: `VF alice ${id}` })).body.data
      .stream.id;
    bobStream = (await send(bob, 'post', '/streams', { title: `VF bob ${id}` })).body.data.stream
      .id;
    privateStream = (
      await send(alice, 'post', '/streams', { title: `VF private ${id}`, visibility: 'PRIVATE' })
    ).body.data.stream.id;
  });

  after(async () => {
    for (const s of [aliceStream, bobStream, privateStream]) await getRedis().del(`viewers:${s}`);
    await prisma.user.deleteMany({ where: { username: { in: Object.values(names) } } });
    await closeRedis();
  });

  describe('heartbeats', () => {
    it('rejects heartbeats for streams that are not live', async () => {
      const res = await beat(anon, aliceStream);
      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, 'NOT_LIVE');
    });

    it('validates the client id', async () => {
      await makeLive(aliceStream);
      const res = await send(anon, 'post', `/streams/${aliceStream}/viewers/heartbeat`, {
        clientId: 'nope'
      });
      assert.equal(res.status, 400);
    });

    it('hides private streams from other viewers (404)', async () => {
      await makeLive(privateStream);
      assert.equal((await beat(carol, privateStream)).status, 404);
      await prisma.stream.update({ where: { id: privateStream }, data: { status: 'ENDED' } });
    });

    it('counts anonymous tabs individually and signed-in users once', async () => {
      const tab = uuid();
      assert.equal((await beat(anon, aliceStream, tab)).body.data.viewerCount, 1);
      assert.equal((await beat(anon, aliceStream, tab)).body.data.viewerCount, 1, 'same tab again');
      assert.equal(
        (await beat(anon, aliceStream)).body.data.viewerCount,
        2,
        'second anonymous tab'
      );
      await beat(carol, aliceStream, uuid());
      const res = await beat(carol, aliceStream, uuid()); // carol in another tab
      assert.equal(res.status, 200);
      assert.equal(res.body.data.viewerCount, 3, 'carol counted once');
    });

    it('drops viewers whose last heartbeat is outside the window', async () => {
      const old = Date.now() - config.viewers.windowMs - 1000;
      await recordHeartbeat(aliceStream, 'a:stale-viewer', old);
      const res = await anon.get(`/streams/${aliceStream}`);
      assert.equal(res.body.data.stream.viewerCount, 3);
    });

    it('exposes viewerCount on stream responses', async () => {
      const res = await anon.get(`/streams/${aliceStream}`);
      assert.equal(res.body.data.stream.viewerCount, 3);
      assert.equal(res.body.data.stream.reconnecting, false);
    });
  });

  describe('discovery ranking', () => {
    it('sorts live streams by viewers by default and by recency on request', async () => {
      await makeLive(bobStream); // newer start, but only 1 viewer
      await beat(anon, bobStream);
      const byViewers = await anon.get('/streams').query({ status: 'LIVE', q: `VF`, limit: 50 });
      const ids = byViewers.body.data.streams.map((s: { id: string }) => s.id);
      assert.ok(ids.indexOf(aliceStream) < ids.indexOf(bobStream), 'alice (3 viewers) first');

      const recent = await anon
        .get('/streams')
        .query({ status: 'LIVE', q: `VF`, sort: 'recent', limit: 50 });
      const rIds = recent.body.data.streams.map((s: { id: string }) => s.id);
      assert.ok(rIds.indexOf(bobStream) < rIds.indexOf(aliceStream), 'bob started most recently');
    });

    it('filters by creator', async () => {
      const res = await anon.get('/streams').query({ status: 'LIVE', creator: names.bob });
      assert.deepEqual(
        res.body.data.streams.map((s: { id: string }) => s.id),
        [bobStream]
      );
    });
  });

  describe('peak viewers and reconnect state', () => {
    it('records the peak during sync and never lowers it', async () => {
      const paths = async () => [
        { name: `live/${names.alice}`, ready: true },
        { name: `live/${names.bob}`, ready: true }
      ];
      await syncStreams({
        listPaths: paths,
        streamIds: [aliceStream, bobStream],
        viewerCounts: async () => new Map([[aliceStream, 7]])
      });
      await syncStreams({
        listPaths: paths,
        streamIds: [aliceStream, bobStream],
        viewerCounts: async () => new Map([[aliceStream, 4]])
      });
      const s = await prisma.stream.findUniqueOrThrow({ where: { id: aliceStream } });
      assert.equal(s.peakViewers, 7);
    });

    it('flags a live stream whose publisher dropped as reconnecting', async () => {
      await syncStreams({
        listPaths: async () => [{ name: `live/${names.bob}`, ready: true }],
        streamIds: [aliceStream, bobStream],
        viewerCounts: async () => new Map()
      });
      const res = await anon.get(`/streams/${aliceStream}`);
      assert.equal(res.body.data.stream.status, 'LIVE');
      assert.equal(res.body.data.stream.reconnecting, true);
    });

    it('end clears viewers; going live again resets the peak', async () => {
      const end = await send(alice, 'post', `/streams/${aliceStream}/end`);
      assert.equal(end.status, 200);
      assert.equal(end.body.data.stream.viewerCount, 0);
      assert.equal(await getRedis().exists(`viewers:${aliceStream}`), 0);
      const goLive = await send(alice, 'post', `/streams/${aliceStream}/go-live`);
      assert.equal(goLive.body.data.stream.peakViewers, 0);
      await send(alice, 'post', `/streams/${aliceStream}/end`);
    });
  });

  describe('follows and channels', () => {
    it('requires authentication to follow', async () => {
      assert.equal((await send(anon, 'put', `/users/${names.alice}/follow`)).status, 401);
    });

    it('follows idempotently and reports the follower count', async () => {
      const first = await send(carol, 'put', `/users/${names.alice}/follow`);
      assert.equal(first.status, 200);
      assert.deepEqual(first.body.data, { following: true, followerCount: 1 });
      const again = await send(carol, 'put', `/users/${names.alice.toUpperCase()}/follow`);
      assert.deepEqual(again.body.data, { following: true, followerCount: 1 });
      await send(carol, 'put', `/users/${names.bob}/follow`);
    });

    it('rejects following yourself and unknown or malformed channels', async () => {
      const self = await send(alice, 'put', `/users/${names.alice}/follow`);
      assert.equal(self.status, 400);
      assert.equal(self.body.error.code, 'CANNOT_FOLLOW_SELF');
      assert.equal((await send(carol, 'put', '/users/nobody_here_xyz/follow')).status, 404);
      assert.equal((await anon.get('/users/../etc')).status, 404);
      assert.equal((await anon.get('/users/x')).status, 404);
    });

    it('channel profile reflects the viewer', async () => {
      const asCarol = await carol.get(`/users/${names.alice}`);
      assert.equal(asCarol.status, 200);
      assert.equal(asCarol.body.data.followerCount, 1);
      assert.equal(asCarol.body.data.isFollowing, true);
      assert.equal(asCarol.body.data.isSelf, false);
      const asAnon = await anon.get(`/users/${names.alice}`);
      assert.equal(asAnon.body.data.isFollowing, false);
      const asSelf = await alice.get(`/users/${names.alice}`);
      assert.equal(asSelf.body.data.isSelf, true);
      assert.equal(asSelf.body.data.followingCount, 0);
    });

    it('channel shows the live stream', async () => {
      const res = await anon.get(`/users/${names.bob}`);
      assert.equal(res.body.data.liveStream.id, bobStream);
      assert.equal((await anon.get(`/users/${names.alice}`)).body.data.liveStream, null);
    });

    it('lists followed creators with live ones first', async () => {
      const res = await carol.get('/users/me/following');
      assert.equal(res.status, 200);
      const list = res.body.data.following as {
        username: string;
        liveStream: { id: string } | null;
      }[];
      assert.deepEqual(
        list.map((f) => f.username),
        [names.bob, names.alice]
      );
      assert.equal(list[0].liveStream?.id, bobStream);
      assert.equal((await anon.get('/users/me/following')).status, 401);
    });

    it('/streams?following=true needs a session and only shows followed creators', async () => {
      assert.equal((await anon.get('/streams').query({ following: 'true' })).status, 401);
      const res = await carol.get('/streams').query({ following: 'true', status: 'LIVE' });
      const creators = res.body.data.streams.map(
        (s: { creator: { username: string } }) => s.creator.username
      );
      assert.ok(creators.length > 0);
      assert.ok(creators.every((c: string) => c === names.alice || c === names.bob));
      const none = await alice.get('/streams').query({ following: 'true' });
      assert.equal(none.body.data.streams.length, 0, 'alice follows nobody');
    });

    it('unfollows idempotently', async () => {
      const res = await send(carol, 'delete', `/users/${names.alice}/follow`);
      assert.deepEqual(res.body.data, { following: false, followerCount: 0 });
      const again = await send(carol, 'delete', `/users/${names.alice}/follow`);
      assert.equal(again.status, 200);
    });
  });
});
