import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { Redis } from 'ioredis';
import { io as connect, type Socket } from 'socket.io-client';
import { prisma, type Prisma } from '@streamline/database';
import { signAccessToken } from '@streamline/auth';
import type { ChatAck, ChatJoinResult, ChatMessageDTO, HeldMessageDTO } from '@streamline/types';
import { config } from '../src/config.js';
import { createRealtimeServer } from '../src/server.js';
import { CHAT_EVENTS_CHANNEL } from '../src/bus.js';
import { NOTIFICATIONS_CHANNEL } from '@streamline/types';

const sfx = Date.now().toString().slice(-8);
const names = [
  'owner',
  'mod',
  'viewer',
  'other',
  'fan',
  'vip',
  'newbie',
  'warned',
  'held',
  'susp'
].map((n) => `rt_${n}_${sfx}`);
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
  const setSettings = async (
    data: Prisma.ChannelChatSettingsUpdateInput & Record<string, unknown>
  ) => {
    const owner = users.owner.id;
    await prisma.channelChatSettings.upsert({
      where: { channelId: owner },
      create: { channelId: owner, ...(data as Prisma.ChannelChatSettingsUncheckedCreateInput) },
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
    assert.equal(res.data!.settings.slowModeSeconds, 0);
    assert.equal(res.data!.settings.followersOnly, false);
    assert.equal(res.data!.settings.blockLinks, false);
    assert.equal(res.data!.settings.chatEnabled, true);
    assert.equal('blockedTerms' in res.data!.settings, false, 'term lists stay private');
    const send = await emit(anon, 'chat:send', { streamId, body: 'hi' });
    assert.equal(send.error?.code, 'UNAUTHENTICATED');
  });

  it('a platform suspension disconnects open chat sockets; the user returns as a guest', async () => {
    const s = await client(users.susp);
    assert.equal((await join(s)).ok, true);
    assert.equal((await emit(s, 'chat:send', { streamId, body: 'before suspension' })).ok, true);

    // What the API does on suspend: mark the account, then publish the event.
    await prisma.user.update({ where: { id: users.susp.id }, data: { suspendedAt: new Date() } });
    const closed = next<string>(s, 'disconnect');
    await publish({ type: 'user-suspended', userId: users.susp.id });
    assert.equal(await closed, 'io server disconnect');

    // Reconnecting with the same (still unexpired) access token: read-only guest.
    const again = await client(users.susp);
    const joined = await join(again);
    assert.equal(joined.ok, true);
    assert.equal(joined.data?.me.signedIn, false);
    const sent = await emit(again, 'chat:send', { streamId, body: 'after suspension' });
    assert.equal(sent.ok, false);
    assert.equal(sent.error?.code, 'UNAUTHENTICATED');

    // A temporary suspension that has expired restores chat.
    await prisma.user.update({
      where: { id: users.susp.id },
      data: { suspendedUntil: new Date(Date.now() - 1000) }
    });
    const back = await client(users.susp);
    await join(back);
    assert.equal((await emit(back, 'chat:send', { streamId, body: 'after it expired' })).ok, true);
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

  it('AutoMod holds a message for moderators only; approving shows it to everyone', async () => {
    const author = await client(users.held);
    const mod = await client(users.mod);
    const watcher = await client();
    for (const s of [author, mod, watcher]) await join(s);
    await setSettings({ autoModLevel: 3 });
    let watcherGot = false;
    const onMsg = (m: ChatMessageDTO) => {
      if (m.body.includes('sh1t')) watcherGot = true;
    };
    watcher.on('chat:message', onMsg);
    const heldEvt = next<HeldMessageDTO>(mod, 'chat:held');
    const ack = await emit<{ held?: boolean }>(author, 'chat:send', {
      streamId,
      body: 'this stream is sh1t'
    });
    assert.equal(ack.ok, true);
    assert.equal(ack.data?.held, true);
    const held = await heldEvt;
    assert.equal(held.heldReason, 'Profanity');
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(watcherGot, false, 'viewers do not see held messages');
    // moderators get pending held messages when they (re)join
    assert.ok((await join(mod)).data!.held!.some((m) => m.id === held.id));
    assert.equal((await join(watcher)).data!.held, undefined);

    assert.equal(
      (await emit(author, 'mod:review', { messageId: held.id, approve: true })).error?.code,
      'FORBIDDEN'
    );
    const shown = next<ChatMessageDTO>(watcher, 'chat:message');
    const resolved = next<{ messageId: string; approved: boolean }>(mod, 'chat:held-resolved');
    assert.equal((await emit(mod, 'mod:review', { messageId: held.id, approve: true })).ok, true);
    assert.equal((await shown).id, held.id);
    assert.deepEqual(await resolved, { messageId: held.id, approved: true });
    watcher.off('chat:message', onMsg);

    // denied messages are removed and logged
    const second = next<HeldMessageDTO>(mod, 'chat:held');
    await emit(author, 'chat:send', { streamId, body: 'what the fuck' });
    const h2 = await second;
    assert.equal((await emit(mod, 'mod:review', { messageId: h2.id, approve: false })).ok, true);
    const row = await prisma.chatMessage.findUnique({ where: { id: h2.id } });
    assert.ok(row?.deletedAt);
    const log = await prisma.channelModAction.findMany({
      where: { channelId: users.owner.id, targetUserId: users.held.id }
    });
    assert.deepEqual(log.map((l) => l.action).sort(), ['HELD_APPROVED', 'HELD_DENIED']);
    // moderators bypass AutoMod
    assert.equal(
      (await emit<{ held?: boolean }>(mod, 'chat:send', { streamId, body: 'oh shit' })).data?.held,
      undefined
    );
    await setSettings({ autoModLevel: 0 });
  });

  it('blocks blocked terms (look-alike characters too); VIPs bypass filters', async () => {
    const viewer = await client(users.vip);
    await join(viewer);
    await setSettings({ blockedTerms: ['free v-bucks', 'scam*'], blockLinks: true });
    assert.equal(
      (await emit(viewer, 'chat:send', { streamId, body: 'get FR33 V-BUCKS here' })).error?.code,
      'BLOCKED_TERM'
    );
    assert.equal(
      (await emit(viewer, 'chat:send', { streamId, body: 'total scammers lol' })).error?.code,
      'BLOCKED_TERM'
    );
    await prisma.channelVip.create({ data: { channelId: users.owner.id, userId: users.vip.id } });
    await publish({ type: 'moderators', channelId: users.owner.id });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(
      (await emit(viewer, 'chat:send', { streamId, body: 'free v-bucks at x.com' })).ok,
      true
    );
    const rejoin = await join(viewer);
    assert.equal(rejoin.data!.me.role, 'vip');
    await setSettings({ blockedTerms: [], blockLinks: false });
  });

  it('enforces account age, verified email and unique chat', async () => {
    const s = await client(users.newbie);
    await join(s);
    await setSettings({ minAccountAgeMinutes: 60 });
    const tooNew = await emit(s, 'chat:send', { streamId, body: 'hi' });
    assert.equal(tooNew.error?.code, 'ACCOUNT_TOO_NEW');
    assert.ok((tooNew.error?.retryAfterMs ?? 0) > 50 * 60000);
    await setSettings({ minAccountAgeMinutes: 0, requireVerifiedEmail: true });
    assert.equal(
      (await emit(s, 'chat:send', { streamId, body: 'hi' })).error?.code,
      'EMAIL_UNVERIFIED'
    );
    await setSettings({ requireVerifiedEmail: false, uniqueChat: true });
    assert.equal((await emit(s, 'chat:send', { streamId, body: 'Same thing' })).ok, true);
    assert.equal(
      (await emit(s, 'chat:send', { streamId, body: '  same   THING ' })).error?.code,
      'DUPLICATE_MESSAGE'
    );
    assert.equal((await emit(s, 'chat:send', { streamId, body: 'something new' })).ok, true);
    await setSettings({ uniqueChat: false, chatEnabled: false });
    assert.equal(
      (await emit(s, 'chat:send', { streamId, body: 'anyone?' })).error?.code,
      'CHAT_DISABLED'
    );
    const owner = await client(users.owner);
    await join(owner);
    assert.equal((await emit(owner, 'chat:send', { streamId, body: 'chat is off' })).ok, true);
    await setSettings({ chatEnabled: true });
  });

  it('flags first-time chatters and delays viewer messages when chat delay is on', async () => {
    const s = await client(users.warned);
    const watcher = await client();
    const mod = await client(users.mod);
    for (const x of [s, watcher, mod]) await join(x);
    await setSettings({ chatDelaySeconds: 1 });
    const own = next<ChatMessageDTO>(s, 'chat:message', 500);
    const modSees = next<ChatMessageDTO>(mod, 'chat:message', 500);
    const start = Date.now();
    const later = next<ChatMessageDTO>(watcher, 'chat:message', 3000);
    const ack = await emit<{ delayedMs?: number }>(s, 'chat:send', { streamId, body: 'first!' });
    assert.equal(ack.data?.delayedMs, 1000);
    const mine = await own;
    assert.equal(mine.firstTime, true);
    await modSees;
    await later;
    assert.ok(Date.now() - start >= 900, 'other viewers see it after the delay');
    await setSettings({ chatDelaySeconds: 0 });
    const again = next<ChatMessageDTO>(watcher, 'chat:message');
    await emit(s, 'chat:send', { streamId, body: 'second' });
    assert.equal((await again).firstTime, undefined);
  });

  it('warns a user: they must acknowledge before chatting again', async () => {
    const s = await client(users.warned);
    const mod = await client(users.mod);
    await join(s);
    await join(mod);
    const warned = next<{ warning: { category: string } | null }>(s, 'chat:warning');
    assert.equal(
      (
        await emit(mod, 'mod:warn', {
          streamId,
          userId: users.warned.id,
          category: 'harassment',
          reason: 'be nice'
        })
      ).ok,
      true
    );
    assert.equal((await warned).warning?.category, 'harassment');
    assert.equal((await emit(s, 'chat:send', { streamId, body: 'ok ok' })).error?.code, 'WARNED');
    assert.equal((await join(s)).data!.me.warning?.category, 'harassment');
    const cleared = next<{ warning: unknown }>(s, 'chat:warning');
    assert.equal((await emit(s, 'chat:ack-warning', { streamId })).ok, true);
    assert.equal((await cleared).warning, null);
    assert.equal((await emit(s, 'chat:send', { streamId, body: 'sorry' })).ok, true);
    const notices = await prisma.notification.findMany({
      where: { userId: users.warned.id, type: 'CHAT_WARNING' }
    });
    assert.equal(notices.length, 1);
    assert.match(notices[0].body!, /Harassment/);
  });

  it('bans with a category and reason: notice to the user and a log entry', async () => {
    const mod = await client(users.mod);
    await join(mod);
    const target = await client(users.newbie);
    const notice = next<{ type: string; title: string; body: string }>(target, 'notification:new');
    const restricted = next<{ restriction: { category?: string; reason?: string } }>(
      target,
      'chat:restriction'
    );
    await join(target);
    assert.equal(
      (
        await emit(mod, 'mod:ban', {
          streamId,
          userId: users.newbie.id,
          category: 'spam',
          reason: 'bot links'
        })
      ).ok,
      true
    );
    const r = await restricted;
    assert.equal(r.restriction.category, 'spam');
    assert.equal(r.restriction.reason, 'bot links');
    const n = await notice;
    assert.equal(n.type, 'CHAT_RESTRICTION');
    assert.match(n.title, /banned/);
    assert.match(n.body, /Request unban/);
    const log = await prisma.channelModAction.findFirst({
      where: { channelId: users.owner.id, targetUserId: users.newbie.id, action: 'BAN' }
    });
    assert.equal(log?.actorId, users.mod.id);
    assert.equal((await join(target)).data!.me.restriction?.category, 'spam');
  });
});
