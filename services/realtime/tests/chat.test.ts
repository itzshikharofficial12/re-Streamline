import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Redis } from 'ioredis';
import { io as connect, type Socket } from 'socket.io-client';
import { prisma } from '@streamline/database';
import { signAccessToken } from '@streamline/auth';
import type { ChatAck, ChatJoinResult, ChatMessageDTO } from '@streamline/types';
import { config } from '../src/config.js';
import { createRealtimeServer } from '../src/server.js';
import { CHAT_EVENTS_CHANNEL } from '../src/bus.js';
import { NOTIFICATIONS_CHANNEL } from '@streamline/types';

const sfx = Date.now().toString().slice(-8);
const names = ['owner', 'mod', 'viewer', 'other', 'fan'].map((n) => `rt_${n}_${sfx}`);
type U = { id: string; username: string; token: string };

describe('Realtime chat and moderation', () => {
  const httpServer = http.createServer();
  const redis = {
    pub: new Redis(config.redisUrl),
    sub: new Redis(config.redisUrl),
    adapterSub: new Redis(config.redisUrl)
  };
  let rt: Awaited<ReturnType<typeof createRealtimeServer>>;
  let url = '';
  const users: Record<string, U> = {};
  const sockets: Socket[] = [];
  let streamId = '';
  let offlineStream = '';
  let privateStream = '';

  const client = (u?: U, origin?: string): Promise<Socket> =>
    new Promise((resolve, reject) => {
      const s = connect(url, {
        transports: ['websocket'],
        extraHeaders: {
          ...(u ? { cookie: `access_token=${u.token}` } : {}),
          ...(origin ? { origin } : {})
        },
        reconnection: false
      });
      sockets.push(s);
      s.on('connect', () => resolve(s));
      s.on('connect_error', reject);
    });
  const emit = <T = undefined>(s: Socket, event: string, payload: object) =>
    new Promise<ChatAck<T>>((resolve) => s.emit(event, payload, resolve));
  const next = <T>(s: Socket, event: string, ms = 2000) =>
    new Promise<T>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error(`timeout waiting for ${event}`)), ms);
      s.once(event, (p: T) => {
        clearTimeout(t);
        resolve(p);
      });
    });
  const join = (s: Socket, id = streamId) => emit<ChatJoinResult>(s, 'chat:join', { streamId: id });
  const publish = (e: object) => redis.pub.publish(CHAT_EVENTS_CHANNEL, JSON.stringify(e));
  const setSettings = async (data: {
    slowModeSeconds?: number;
    followersOnly?: boolean;
    blockLinks?: boolean;
  }) => {
    const owner = users.owner.id;
    await prisma.channelChatSettings.upsert({
      where: { channelId: owner },
      create: { channelId: owner, ...data },
      update: data
    });
    await publish({ type: 'settings', channelId: owner });
    await new Promise((r) => setTimeout(r, 150));
  };

  before(async () => {
    await Promise.all(
      Object.values(redis).map((r) =>
        r.status === 'ready' ? null : new Promise((res) => r.once('ready', res))
      )
    );
    rt = await createRealtimeServer(httpServer, { redis, frontendUrl: 'http://localhost:3000' });
    await new Promise<void>((r) => httpServer.listen(0, r));
    url = `http://localhost:${(httpServer.address() as AddressInfo).port}`;
    for (const name of names) {
      const row = await prisma.user.create({
        data: { email: `${name}@streamline.live`, username: name, passwordHash: 'x' }
      });
      const token = await signAccessToken(
        { userId: row.id, email: row.email, username: row.username },
        { ...config.jwt, expiresIn: '10m' }
      );
      users[name.split('_')[1]] = { id: row.id, username: row.username, token };
    }
    await prisma.channelModerator.create({
      data: { channelId: users.owner.id, userId: users.mod.id }
    });
    await prisma.follow.create({ data: { followerId: users.fan.id, followingId: users.owner.id } });
    const mk = (
      title: string,
      status: 'LIVE' | 'OFFLINE',
      visibility: 'PUBLIC' | 'PRIVATE' = 'PUBLIC'
    ) => prisma.stream.create({ data: { userId: users.owner.id, title, status, visibility } });
    streamId = (await mk('rt live', 'LIVE')).id;
    offlineStream = (await mk('rt offline', 'OFFLINE')).id;
    privateStream = (await mk('rt private', 'LIVE', 'PRIVATE')).id;
  });

  after(async () => {
    for (const s of sockets) s.disconnect();
    await rt.close();
    await new Promise((r) => httpServer.close(r));
    await prisma.user.deleteMany({ where: { username: { in: names } } });
    for (const r of Object.values(redis)) r.disconnect();
  });

  it('rejects connections from other websites (Origin check)', async () => {
    await assert.rejects(client(undefined, 'https://evil.example'));
  });

  it('anonymous viewers can read but not send', async () => {
    const anon = await client();
    const res = await join(anon);
    assert.equal(res.ok, true);
    assert.equal(res.data!.me.signedIn, false);
    assert.deepEqual(res.data!.settings, {
      slowModeSeconds: 0,
      followersOnly: false,
      blockLinks: false
    });
    const send = await emit(anon, 'chat:send', { streamId, body: 'hi' });
    assert.equal(send.error?.code, 'UNAUTHENTICATED');
  });

  it('hides private streams and validates ids', async () => {
    const viewer = await client(users.viewer);
    assert.equal((await join(viewer, privateStream)).error?.code, 'NOT_FOUND');
    assert.equal((await join(viewer, 'not-a-uuid')).error?.code, 'NOT_FOUND');
    const owner = await client(users.owner);
    assert.equal((await join(owner, privateStream)).ok, true);
  });

  it('delivers messages to everyone in the room with the sender role', async () => {
    const viewer = await client(users.viewer);
    const owner = await client(users.owner);
    const watcher = await client();
    for (const s of [viewer, owner, watcher]) await join(s);
    const got = next<ChatMessageDTO>(watcher, 'chat:message');
    const ack = await emit(viewer, 'chat:send', { streamId, body: '  hello\u0007 world  ' });
    assert.equal(ack.ok, true);
    const msg = await got;
    assert.equal(msg.body, 'hello world', 'trimmed and control characters removed');
    assert.equal(msg.user.username, users.viewer.username);
    assert.equal(msg.user.role, 'viewer');
    const fromOwner = next<ChatMessageDTO>(watcher, 'chat:message');
    await emit(owner, 'chat:send', { streamId, body: 'welcome!' });
    assert.equal((await fromOwner).user.role, 'owner');
  });

  it('rejects empty, oversized and offline-stream messages', async () => {
    const viewer = await client(users.other);
    await join(viewer);
    assert.equal(
      (await emit(viewer, 'chat:send', { streamId, body: '   ' })).error?.code,
      'INVALID_MESSAGE'
    );
    assert.equal(
      (await emit(viewer, 'chat:send', { streamId, body: 'x'.repeat(501) })).error?.code,
      'INVALID_MESSAGE'
    );
    await join(viewer, offlineStream);
    assert.equal(
      (await emit(viewer, 'chat:send', { streamId: offlineStream, body: 'hi' })).error?.code,
      'CHAT_CLOSED'
    );
  });

  it('rate limits bursts', async () => {
    const s = await client(users.fan);
    await join(s);
    const results = [];
    for (let i = 0; i < config.chat.rateLimitCount + 1; i++) {
      results.push(await emit(s, 'chat:send', { streamId, body: `burst ${i}` }));
    }
    const last = results.at(-1)!;
    assert.equal(last.error?.code, 'RATE_LIMITED');
    assert.ok((last.error?.retryAfterMs ?? 0) > 0);
    await redis.pub.del(`chat:rl:${users.owner.id}:${users.fan.id}`);
  });

  it('broadcasts settings changes and enforces slow mode (moderators exempt)', async () => {
    const viewer = await client(users.other);
    const mod = await client(users.mod);
    await join(viewer);
    await join(mod);
    const changed = next<{ settings: { slowModeSeconds: number } }>(viewer, 'chat:settings');
    await setSettings({ slowModeSeconds: 30 });
    assert.equal((await changed).settings.slowModeSeconds, 30);
    assert.equal((await emit(viewer, 'chat:send', { streamId, body: 'one' })).ok, true);
    const second = await emit(viewer, 'chat:send', { streamId, body: 'two' });
    assert.equal(second.error?.code, 'SLOW_MODE');
    assert.ok((second.error?.retryAfterMs ?? 0) > 25000);
    assert.equal((await emit(mod, 'chat:send', { streamId, body: 'mod 1' })).ok, true);
    assert.equal((await emit(mod, 'chat:send', { streamId, body: 'mod 2' })).ok, true);
    await setSettings({ slowModeSeconds: 0 });
  });

  it('enforces followers-only chat and link blocking', async () => {
    const stranger = await client(users.viewer);
    const fan = await client(users.fan);
    await join(stranger);
    await join(fan);
    await setSettings({ followersOnly: true, blockLinks: true });
    assert.equal(
      (await emit(stranger, 'chat:send', { streamId, body: 'hey' })).error?.code,
      'FOLLOWERS_ONLY'
    );
    assert.equal(
      (await emit(fan, 'chat:send', { streamId, body: 'go to spam.com now' })).error?.code,
      'LINKS_BLOCKED'
    );
    assert.equal((await emit(fan, 'chat:send', { streamId, body: 'no links here' })).ok, true);
    await setSettings({ followersOnly: false, blockLinks: false });
  });

  it('lets moderators delete messages; viewers only their own', async () => {
    const viewer = await client(users.viewer);
    const other = await client(users.other);
    const mod = await client(users.mod);
    for (const s of [viewer, other, mod]) await join(s);
    const sent = next<ChatMessageDTO>(mod, 'chat:message');
    await emit(viewer, 'chat:send', { streamId, body: 'delete me' });
    const msg = await sent;
    assert.equal((await emit(other, 'mod:delete', { messageId: msg.id })).error?.code, 'FORBIDDEN');
    const deleted = next<{ messageId: string }>(other, 'chat:deleted');
    assert.equal((await emit(mod, 'mod:delete', { messageId: msg.id })).ok, true);
    assert.equal((await deleted).messageId, msg.id);

    const own = next<ChatMessageDTO>(viewer, 'chat:message');
    await emit(viewer, 'chat:send', { streamId, body: 'oops typo' });
    assert.equal((await emit(viewer, 'mod:delete', { messageId: (await own).id })).ok, true);
  });

  it('times out a viewer: their messages vanish and they cannot chat', async () => {
    const viewer = await client(users.viewer);
    const mod = await client(users.mod);
    const watcher = await client();
    for (const s of [viewer, mod, watcher]) await join(s);
    await emit(viewer, 'chat:send', { streamId, body: 'before timeout' });
    const cleared = next<{ userId: string }>(watcher, 'chat:user-cleared');
    const restricted = next<{ restriction: { until: string | null } | null }>(
      viewer,
      'chat:restriction'
    );
    const ack = await emit(mod, 'mod:timeout', { streamId, userId: users.viewer.id, seconds: 60 });
    assert.equal(ack.ok, true);
    assert.equal((await cleared).userId, users.viewer.id);
    assert.ok((await restricted).restriction?.until);
    const send = await emit(viewer, 'chat:send', { streamId, body: 'am I muted?' });
    assert.equal(send.error?.code, 'TIMED_OUT');
    const rejoin = await join(viewer);
    assert.ok(rejoin.data!.me.restriction?.until);
  });

  it('respects the moderation hierarchy', async () => {
    const mod = await client(users.mod);
    const viewerSock = await client(users.other);
    await join(mod);
    await join(viewerSock);
    assert.equal(
      (await emit(mod, 'mod:ban', { streamId, userId: users.owner.id })).error?.code,
      'FORBIDDEN'
    );
    assert.equal(
      (await emit(mod, 'mod:timeout', { streamId, userId: users.mod.id, seconds: 60 })).error?.code,
      'FORBIDDEN'
    );
    assert.equal(
      (await emit(viewerSock, 'mod:ban', { streamId, userId: users.fan.id })).error?.code,
      'FORBIDDEN'
    );
    assert.equal(
      (await emit(mod, 'mod:timeout', { streamId, userId: users.fan.id, seconds: 1 })).error?.code,
      'INVALID_MESSAGE'
    );
  });

  it('bans permanently, and lifting the ban (API event) restores chat', async () => {
    const owner = await client(users.owner);
    const other = await client(users.other);
    await join(owner);
    await join(other);
    const banned = next<{ restriction: { until: string | null } | null }>(
      other,
      'chat:restriction'
    );
    assert.equal((await emit(owner, 'mod:ban', { streamId, userId: users.other.id })).ok, true);
    assert.equal((await banned).restriction?.until, null);
    assert.equal(
      (await emit(other, 'chat:send', { streamId, body: 'hello?' })).error?.code,
      'BANNED'
    );

    await prisma.channelBan.delete({
      where: { channelId_userId: { channelId: users.owner.id, userId: users.other.id } }
    });
    const lifted = next<{ restriction: unknown }>(other, 'chat:restriction');
    await publish({ type: 'restriction', channelId: users.owner.id, userId: users.other.id });
    assert.equal((await lifted).restriction, null);
    assert.equal((await emit(other, 'chat:send', { streamId, body: 'back!' })).ok, true);
  });

  it('delivers notifications published by the API to that user only', async () => {
    const fan = await client(users.fan);
    const other = await client(users.other);
    let otherGot = false;
    other.on('notification:new', () => (otherGot = true));
    const got = next<{ type: string; title: string }>(fan, 'notification:new');
    await redis.pub.publish(
      NOTIFICATIONS_CHANNEL,
      JSON.stringify({
        userIds: [users.fan.id],
        notification: {
          type: 'LIVE',
          actor: { username: users.owner.username },
          streamId,
          recordingId: null,
          title: 'rt live',
          createdAt: new Date().toISOString()
        }
      })
    );
    const n = await got;
    assert.equal(n.type, 'LIVE');
    assert.equal(n.title, 'rt live');
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(otherGot, false);
  });

  it('persists messages in batches and serves history without deleted ones', async () => {
    await rt.buffer.flush();
    const rows = await prisma.chatMessage.findMany({ where: { streamId } });
    assert.ok(rows.some((r) => r.body === 'hello world'));
    assert.ok(rows.some((r) => r.body === 'delete me' && r.deletedAt !== null));
    assert.ok(rows.some((r) => r.body === 'before timeout' && r.deletedAt !== null));
    const fresh = await client();
    const history = (await join(fresh)).data!.history;
    const bodies = history.map((m) => m.body);
    assert.ok(bodies.includes('welcome!'));
    assert.ok(!bodies.includes('delete me'));
    assert.ok(!bodies.includes('before timeout'));
    assert.equal(history.find((m) => m.body === 'mod 1')?.user.role, 'moderator');
  });
});
