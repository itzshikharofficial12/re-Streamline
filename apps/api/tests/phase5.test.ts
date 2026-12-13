import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { Redis } from 'ioredis';
import { NOTIFICATIONS_CHANNEL, type NotificationPushEvent } from '@streamline/types';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';
import { config } from '../src/config/env.js';
import { closeRedis, waitForRedis } from '../src/lib/redis.js';
import { syncStreams } from '../src/modules/media/media.sync.js';
import { recordHeartbeat } from '../src/modules/viewers/viewers.service.js';

const ORIGIN = 'http://localhost:3000';
const SECRET = config.media.authSecret;

describe('Phase 5: recordings, analytics, notifications', () => {
  const app = createApp();
  const sfx = Date.now().toString().slice(-8);
  const creator = { name: `p5_creator_${sfx}`, agent: request.agent(app), id: '' };
  const fan = { name: `p5_fan_${sfx}`, agent: request.agent(app), id: '' };
  const sub = new Redis(config.redisUrl);
  const pushes: NotificationPushEvent[] = [];
  let streamId = '';
  let recordingId = '';

  const send = (
    a: request.Agent,
    method: 'post' | 'put' | 'patch' | 'delete',
    url: string,
    body?: object
  ) => {
    const req = a[method](url);
    return req.set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);
  };
  const internal = (path: string, body: object, secret = SECRET) =>
    request(app).post(`/internal/media${path}?secret=${secret}`).send(body);

  before(async () => {
    assert.ok(await waitForRedis());
    await sub.subscribe(NOTIFICATIONS_CHANNEL);
    sub.on('message', (_c, raw) => pushes.push(JSON.parse(raw)));
    for (const u of [creator, fan]) {
      const res = await send(u.agent, 'post', '/auth/signup', {
        email: `${u.name}@streamline.live`,
        username: u.name,
        password: 'SuperSecurePassword123!'
      });
      assert.equal(res.status, 201);
      u.id = res.body.data.user.id;
    }
    streamId = (await send(creator.agent, 'post', '/streams', { title: `P5 stream ${sfx}` })).body
      .data.stream.id;
  });

  after(async () => {
    await prisma.user.deleteMany({ where: { username: { in: [creator.name, fan.name] } } });
    sub.disconnect();
    await closeRedis();
  });

  describe('notifications', () => {
    it('notifies the creator about a new follower (once)', async () => {
      await send(fan.agent, 'put', `/users/${creator.name}/follow`);
      await send(fan.agent, 'put', `/users/${creator.name}/follow`); // idempotent: no second notification
      const res = await creator.agent.get('/notifications');
      assert.equal(res.status, 200);
      const follows = res.body.data.notifications.filter(
        (n: { type: string }) => n.type === 'NEW_FOLLOWER'
      );
      assert.equal(follows.length, 1);
      assert.equal(follows[0].actor.username, fan.name);
      assert.equal(res.body.data.unread, 1);
    });

    it('notifies followers when the stream goes live, with a push event, once per window', async () => {
      await send(creator.agent, 'post', `/streams/${streamId}/go-live`);
      const paths = async () => [{ name: `live/${creator.name}`, ready: true }];
      await syncStreams({
        listPaths: paths,
        streamIds: [streamId],
        viewerCounts: async () => new Map()
      });
      await new Promise((r) => setTimeout(r, 150));
      const list = await fan.agent.get('/notifications');
      const live = list.body.data.notifications.find((n: { type: string }) => n.type === 'LIVE');
      assert.ok(live);
      assert.equal(live.streamId, streamId);
      assert.equal(live.actor.username, creator.name);
      assert.ok(pushes.some((p) => p.userIds.includes(fan.id) && p.notification.type === 'LIVE'));

      // Going live again soon after does not spam followers.
      await prisma.stream.update({ where: { id: streamId }, data: { status: 'STARTING' } });
      await syncStreams({
        listPaths: paths,
        streamIds: [streamId],
        viewerCounts: async () => new Map()
      });
      const again = await fan.agent.get('/notifications');
      assert.equal(
        again.body.data.notifications.filter((n: { type: string }) => n.type === 'LIVE').length,
        1
      );
    });

    it('marks notifications read', async () => {
      assert.equal((await fan.agent.get('/notifications/unread-count')).body.data.unread, 1);
      await send(fan.agent, 'post', '/notifications/read-all');
      assert.equal((await fan.agent.get('/notifications/unread-count')).body.data.unread, 0);
      assert.equal((await request(app).get('/notifications')).status, 401);
    });
  });

  describe('analytics', () => {
    it('writes per-minute buckets from sync and reports totals', async () => {
      const paths = async () => [{ name: `live/${creator.name}`, ready: true }];
      const t0 = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 3 * 60_000);
      // Three minutes of samples: 2 viewers, then 4 (two samples), then 6.
      const samples: [number, number][] = [
        [0, 2],
        [60_000, 4],
        [61_000, 4],
        [120_000, 6]
      ];
      for (const [offset, count] of samples) {
        await syncStreams({
          listPaths: paths,
          streamIds: [streamId],
          now: () => new Date(t0.getTime() + offset),
          viewerCounts: async () => new Map([[streamId, count]])
        });
      }
      await recordHeartbeat(streamId, 'u:viewer-1');
      await recordHeartbeat(streamId, 'u:viewer-2');
      await recordHeartbeat(streamId, 'u:viewer-1');
      const res = await creator.agent.get('/analytics/overview').query({ range: '7d' });
      assert.equal(res.status, 200);
      const t = res.body.data.totals;
      assert.ok(t.liveMinutes >= 3, `liveMinutes ${t.liveMinutes}`);
      assert.ok(t.peakViewers >= 6);
      assert.ok(t.viewerMinutes >= 12, 'avg per minute summed: 2 + 4 + 6');
      assert.equal(t.uniqueViewers, 2);
      assert.equal(t.newFollowers, 1);
      assert.ok(t.broadcasts >= 1);
      assert.equal(res.body.data.days.length, 8, '7 days back plus today');
      assert.ok(res.body.data.streams.some((s: { streamId: string }) => s.streamId === streamId));
    });

    it('validates the range and protects per-stream analytics', async () => {
      assert.equal(
        (await creator.agent.get('/analytics/overview').query({ range: '1y' })).status,
        400
      );
      const own = await creator.agent.get(`/analytics/streams/${streamId}`);
      assert.equal(own.status, 200);
      assert.ok(own.body.data.minutes.length >= 3);
      assert.equal(
        own.body.data.minutes.find((m: { viewersMax: number }) => m.viewersMax === 6)?.viewersAvg,
        6
      );
      assert.equal((await fan.agent.get(`/analytics/streams/${streamId}`)).status, 404);
    });
  });

  describe('recordings', () => {
    it('internal endpoints require the media secret', async () => {
      assert.equal(
        (await internal('/recordings/start', { username: creator.name }, 'nope')).status,
        401
      );
    });

    it('starts one recording per broadcast (idempotent)', async () => {
      const first = await internal('/recordings/start', { username: creator.name });
      assert.equal(first.status, 200);
      recordingId = first.body.data.recordingId;
      const again = await internal('/recordings/start', { username: creator.name });
      assert.equal(again.body.data.recordingId, recordingId);
      assert.equal(
        (await internal('/recordings/start', { username: fan.name })).status,
        409,
        'not live'
      );
    });

    it('in-progress recordings are only visible to the owner', async () => {
      assert.equal((await request(app).get(`/recordings/${recordingId}`)).status, 404);
      const mine = await creator.agent.get('/recordings/me');
      assert.equal(mine.body.data.recordings[0].status, 'RECORDING');
      assert.equal(mine.body.data.recordings[0].playbackUrl, null);
    });

    it('refuses to complete while the broadcast is live, then completes and notifies', async () => {
      const stats = { durationSeconds: 95, sizeBytes: 123456, renditions: ['720p', '360p'] };
      assert.equal((await internal(`/recordings/${recordingId}/complete`, stats)).status, 409);
      await send(creator.agent, 'post', `/streams/${streamId}/end`);
      const done = await internal(`/recordings/${recordingId}/complete`, stats);
      assert.equal(done.status, 200);
      assert.equal(done.body.data.recording.status, 'READY');
      assert.equal(
        done.body.data.recording.playbackUrl,
        `${config.media.hlsOriginUrl}/vod/${recordingId}/master.m3u8`
      );
      const n = await creator.agent.get('/notifications');
      assert.ok(
        n.body.data.notifications.some(
          (x: { type: string; recordingId: string }) =>
            x.type === 'RECORDING_READY' && x.recordingId === recordingId
        )
      );
      assert.equal(
        (await internal('/recordings/00000000-0000-4000-8000-000000000000/complete', stats)).status,
        404
      );
    });

    it('lists READY recordings publicly; owners can unpublish and delete', async () => {
      const pub = await request(app).get('/recordings').query({ creator: creator.name });
      assert.equal(pub.body.data.recordings[0].id, recordingId);
      assert.equal(pub.body.data.recordings[0].durationSeconds, 95);
      assert.equal(
        (await send(fan.agent, 'patch', `/recordings/${recordingId}`, { published: false })).status,
        403
      );
      const hidden = await send(creator.agent, 'patch', `/recordings/${recordingId}`, {
        published: false
      });
      assert.equal(hidden.body.data.recording.published, false);
      assert.equal((await request(app).get(`/recordings/${recordingId}`)).status, 404);
      assert.equal(
        (await request(app).get('/recordings').query({ creator: creator.name })).body.data.total,
        0
      );
      assert.equal((await send(creator.agent, 'delete', `/recordings/${recordingId}`)).status, 204);
      assert.equal((await creator.agent.get(`/recordings/${recordingId}`)).status, 404);
    });
  });
});
