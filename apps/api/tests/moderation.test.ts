import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import request from 'supertest';
import { Redis } from 'ioredis';
import { CHAT_EVENTS_CHANNEL, type ChatBusEvent } from '@streamline/types';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';
import { config } from '../src/config/env.js';
import { closeRedis, waitForRedis } from '../src/lib/redis.js';

const ORIGIN = 'http://localhost:3000';

describe('Moderation API', () => {
  const app = createApp();
  const sfx = Date.now().toString().slice(-8);
  const owner = { name: `md_owner_${sfx}`, agent: request.agent(app), id: '' };
  const helper = { name: `md_helper_${sfx}`, agent: request.agent(app), id: '' };
  const troll = { name: `md_troll_${sfx}`, agent: request.agent(app), id: '' };
  const sub = new Redis(config.redisUrl);
  const events: ChatBusEvent[] = [];

  const send = (
    a: request.Agent,
    method: 'put' | 'post' | 'patch' | 'delete',
    url: string,
    body?: object
  ) => {
    const req = a[method](url);
    return req.set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);
  };
  // Other test suites (e.g. services/realtime) publish on the same Redis channel in
  // parallel, so only look at events for this suite's channel.
  // Waits (up to 2 s) for a new event for this channel; fixed sleeps flaked under CI load.
  let seen = 0;
  const lastEvent = async () => {
    const mine = () => events.filter((e) => 'channelId' in e && e.channelId === owner.id);
    for (let i = 0; i < 40 && mine().length <= seen; i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    const list = mine();
    seen = list.length;
    return list.at(-1);
  };

  before(async () => {
    assert.ok(await waitForRedis());
    await sub.subscribe(CHAT_EVENTS_CHANNEL);
    sub.on('message', (_c, raw) => events.push(JSON.parse(raw)));
    for (const u of [owner, helper, troll]) {
      const res = await send(u.agent, 'post', '/auth/signup', {
        email: `${u.name}@streamline.live`,
        username: u.name,
        password: 'SuperSecurePassword123!'
      });
      assert.equal(res.status, 201);
      u.id = res.body.data.user.id;
    }
  });

  after(async () => {
    await prisma.user.deleteMany({
      where: { username: { in: [owner.name, helper.name, troll.name] } }
    });
    sub.disconnect();
    await closeRedis();
  });

  it('requires a session', async () => {
    assert.equal((await request(app).get('/moderation/settings')).status, 401);
  });

  it('reads defaults and updates settings, publishing an event', async () => {
    const res = await owner.agent.get('/moderation/settings');
    assert.equal(res.body.data.slowModeSeconds, 0);
    assert.equal(res.body.data.followersOnly, false);
    assert.equal(res.body.data.blockLinks, false);
    assert.equal(res.body.data.chatEnabled, true);
    assert.deepEqual(res.body.data.blockedTerms, []);
    const upd = await send(owner.agent, 'patch', '/moderation/settings', {
      slowModeSeconds: 10,
      blockLinks: true
    });
    assert.equal(upd.status, 200);
    assert.equal(upd.body.data.slowModeSeconds, 10);
    assert.equal(upd.body.data.followersOnly, false);
    assert.equal(upd.body.data.blockLinks, true);
    assert.deepEqual(await lastEvent(), { type: 'settings', channelId: owner.id });
  });

  it('validates settings', async () => {
    assert.equal((await send(owner.agent, 'patch', '/moderation/settings', {})).status, 400);
    assert.equal(
      (await send(owner.agent, 'patch', '/moderation/settings', { slowModeSeconds: 9999 })).status,
      400
    );
    assert.equal(
      (await send(owner.agent, 'patch', '/moderation/settings', { followersOnly: 'yes' })).status,
      400
    );
  });

  it('adds and removes moderators', async () => {
    const add = await send(owner.agent, 'put', `/moderation/moderators/${helper.name}`);
    assert.equal(add.status, 200);
    assert.deepEqual(
      add.body.data.moderators.map((m: { username: string }) => m.username),
      [helper.name]
    );
    assert.deepEqual(await lastEvent(), { type: 'moderators', channelId: owner.id });
    const again = await send(owner.agent, 'put', `/moderation/moderators/${helper.name}`);
    assert.equal(again.body.data.moderators.length, 1, 'idempotent');
    assert.equal(
      (await send(owner.agent, 'put', `/moderation/moderators/${owner.name}`)).status,
      400
    );
    assert.equal(
      (await send(owner.agent, 'put', '/moderation/moderators/nobody_xyz_123')).status,
      404
    );
    assert.equal((await send(owner.agent, 'put', '/moderation/moderators/x')).status, 404);
    // helper's own channel is separate
    assert.equal((await helper.agent.get('/moderation/moderators')).body.data.moderators.length, 0);
    const del = await send(owner.agent, 'delete', `/moderation/moderators/${helper.name}`);
    assert.equal(del.body.data.moderators.length, 0);
  });

  it('bans with a timeout, hides their live messages, lists and lifts the ban', async () => {
    const stream = await prisma.stream.create({
      data: { userId: owner.id, title: 'md live', status: 'LIVE' }
    });
    await prisma.chatMessage.create({
      data: { id: crypto.randomUUID(), streamId: stream.id, userId: troll.id, body: 'spam spam' }
    });
    const ban = await send(owner.agent, 'post', '/moderation/bans', {
      username: troll.name,
      durationSeconds: 600,
      reason: 'spam'
    });
    assert.equal(ban.status, 200);
    const entry = ban.body.data.bans[0];
    assert.equal(entry.username, troll.name);
    assert.equal(entry.reason, 'spam');
    assert.ok(new Date(entry.expiresAt).getTime() > Date.now() + 500_000);
    const evt = (await lastEvent()) as Extract<ChatBusEvent, { type: 'restriction' }>;
    assert.equal(evt.type, 'restriction');
    assert.equal(evt.userId, troll.id);
    assert.equal(evt.clear, true);
    const msgs = await prisma.chatMessage.findMany({ where: { streamId: stream.id } });
    assert.ok(msgs.every((m) => m.deletedAt !== null));

    assert.equal(
      (await send(owner.agent, 'post', '/moderation/bans', { username: owner.name })).status,
      400
    );
    assert.equal(
      (
        await send(owner.agent, 'post', '/moderation/bans', {
          username: troll.name,
          durationSeconds: 1
        })
      ).status,
      400
    );

    const lifted = await send(owner.agent, 'delete', `/moderation/bans/${troll.name}`);
    assert.equal(lifted.body.data.bans.length, 0);
    assert.deepEqual(await lastEvent(), {
      type: 'restriction',
      channelId: owner.id,
      userId: troll.id
    });
  });

  it('omits expired timeouts from the list', async () => {
    await prisma.channelBan.create({
      data: {
        channelId: owner.id,
        userId: troll.id,
        expiresAt: new Date(Date.now() - 1000),
        createdById: owner.id
      }
    });
    assert.equal((await owner.agent.get('/moderation/bans')).body.data.bans.length, 0);
  });
});
