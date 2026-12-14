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

describe('Channel moderation: team, shield, warnings, review queue, appeals, log', () => {
  const app = createApp();
  const sfx = Date.now().toString().slice(-8);
  const mk = (n: string) => ({ name: `cm_${n}_${sfx}`, agent: request.agent(app), id: '' });
  const owner = mk('owner');
  const mod = mk('mod');
  const mod2 = mk('modb');
  const troll = mk('troll');
  const fan = mk('fan');
  const all = [owner, mod, mod2, troll, fan];
  const sub = new Redis(config.redisUrl);
  const events: ChatBusEvent[] = [];
  let streamId = '';

  const send = (
    a: request.Agent,
    method: 'put' | 'post' | 'patch' | 'delete',
    url: string,
    body?: object
  ) => a[method](url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);
  const ch = `?channel=${owner.name}`;
  // Waits (up to 2 s) for a matching event; fixed sleeps flaked under CI load.
  const eventsFor = async (type: string, match: (e: ChatBusEvent) => boolean = () => true) => {
    for (let i = 0; i < 40 && !events.some((e) => e.type === type && match(e)); i++) {
      await new Promise((r) => setTimeout(r, 50));
    }
    return events.filter((e) => e.type === type);
  };
  const notices = (userId: string, type: string) =>
    prisma.notification.findMany({ where: { userId, type: type as never } });

  before(async () => {
    assert.ok(await waitForRedis());
    await sub.subscribe(CHAT_EVENTS_CHANNEL);
    sub.on('message', (_c, raw) => events.push(JSON.parse(raw)));
    for (const u of all) {
      const res = await send(u.agent, 'post', '/auth/signup', {
        email: `${u.name}@streamline.live`,
        username: u.name,
        password: 'SuperSecurePassword123!'
      });
      assert.equal(res.status, 201);
      u.id = res.body.data.user.id;
    }
    streamId = (
      await prisma.stream.create({ data: { userId: owner.id, title: 'cm live', status: 'LIVE' } })
    ).id;
    await send(owner.agent, 'put', `/moderation/moderators/${mod.name}`);
    await send(owner.agent, 'put', `/moderation/moderators/${mod2.name}`);
  });

  after(async () => {
    await prisma.user.deleteMany({ where: { username: { in: all.map((u) => u.name) } } });
    sub.disconnect();
    await closeRedis();
  });

  it('stores filters and term lists, and logs what changed', async () => {
    const upd = await send(owner.agent, 'patch', '/moderation/settings', {
      autoModLevel: 2,
      blockedTerms: ['  Free V-Bucks ', 'free v-bucks', 'scam*', '***'],
      allowedTerms: ['Hell'],
      minAccountAgeMinutes: 60,
      chatDelaySeconds: 4,
      rules: '  Be kind.  '
    });
    assert.equal(upd.status, 200);
    assert.deepEqual(
      upd.body.data.blockedTerms,
      ['free v-bucks', 'scam*'],
      'trimmed, lowercased, deduped'
    );
    assert.deepEqual(upd.body.data.allowedTerms, ['hell']);
    assert.equal(upd.body.data.rules, 'Be kind.');
    assert.equal(
      (await send(owner.agent, 'patch', '/moderation/settings', { autoModLevel: 4 })).status,
      400
    );
    assert.equal(
      (await send(owner.agent, 'patch', '/moderation/settings', { chatDelaySeconds: 60 })).status,
      400
    );
    const log = await owner.agent.get('/moderation/log?action=SETTINGS_UPDATED');
    const changed = log.body.data.actions[0].details.changed as string[];
    assert.ok(changed.includes('autoModLevel') && changed.includes('blockedTerms'));
  });

  it('Shield Mode applies strict settings and restores the previous ones', async () => {
    const on = await send(mod.agent, 'post', `/moderation/shield${ch}`, { enabled: true });
    assert.equal(on.status, 200, 'moderators can raise the shield');
    assert.equal(on.body.data.shieldMode, true);
    assert.equal(on.body.data.autoModLevel, 3);
    assert.equal(on.body.data.followersOnly, true);
    assert.equal(on.body.data.minAccountAgeMinutes, 7 * 1440);
    const off = await send(owner.agent, 'post', '/moderation/shield', { enabled: false });
    assert.equal(off.body.data.shieldMode, false);
    assert.equal(off.body.data.autoModLevel, 2, 'restored');
    assert.equal(off.body.data.followersOnly, false);
    assert.equal(off.body.data.minAccountAgeMinutes, 60);
    const actions = (await owner.agent.get('/moderation/log')).body.data.actions.map(
      (a: { action: string }) => a.action
    );
    assert.ok(actions.includes('SHIELD_ON') && actions.includes('SHIELD_OFF'));
  });

  it('lets moderators work on the channel but not change owner-only things', async () => {
    const chans = await mod.agent.get('/moderation/channels');
    assert.deepEqual(
      chans.body.data.channels.map((c: { role: string }) => c.role),
      ['owner', 'moderator']
    );
    assert.equal((await mod.agent.get(`/moderation/overview${ch}`)).status, 200);
    assert.equal(
      (await send(mod.agent, 'patch', `/moderation/settings${ch}`, { slowModeSeconds: 5 })).status,
      403
    );
    assert.equal((await send(mod.agent, 'put', `/moderation/vips/${fan.name}${ch}`)).status, 403);
    assert.equal((await fan.agent.get(`/moderation/overview${ch}`)).status, 403, 'not a moderator');
    // hierarchy: moderators cannot act on other moderators or the owner
    assert.equal(
      (await send(mod.agent, 'post', `/moderation/bans${ch}`, { username: mod2.name })).status,
      403
    );
    assert.equal(
      (await send(mod.agent, 'post', `/moderation/bans${ch}`, { username: owner.name })).status,
      400
    );
  });

  it('manages VIPs (one role per person)', async () => {
    const add = await send(owner.agent, 'put', `/moderation/vips/${fan.name}`);
    assert.deepEqual(
      add.body.data.vips.map((v: { username: string }) => v.username),
      [fan.name]
    );
    assert.equal((await send(owner.agent, 'put', `/moderation/vips/${mod.name}`)).status, 400);
    const del = await send(owner.agent, 'delete', `/moderation/vips/${fan.name}`);
    assert.equal(del.body.data.vips.length, 0);
  });

  it('a moderator time-out carries a category and reason, notifies the user and is logged', async () => {
    const res = await send(mod.agent, 'post', `/moderation/bans${ch}`, {
      username: troll.name,
      durationSeconds: 600,
      category: 'spam',
      reason: 'posting links'
    });
    assert.equal(res.status, 200);
    const entry = res.body.data.bans[0];
    assert.equal(entry.category, 'spam');
    assert.equal(entry.createdBy, mod.name);
    const [n] = await notices(troll.id, 'CHAT_RESTRICTION');
    assert.match(n.title!, /timed out for 10 minutes/);
    assert.match(n.body!, /Spam or scams/);
    assert.match(n.body!, /posting links/);
    const evt = (
      await eventsFor(
        'restriction',
        (e) => 'channelId' in e && e.channelId === owner.id && 'category' in e
      )
    )
      .filter((e) => e.channelId === owner.id)
      .at(-1) as Extract<ChatBusEvent, { type: 'restriction' }>;
    assert.equal(evt.category, 'spam');
    const log = await owner.agent.get(`/moderation/log?action=TIMEOUT&target=${troll.name}`);
    assert.equal(log.body.data.actions[0].actor, mod.name);
    assert.equal(log.body.data.actions[0].details.seconds, 600);
  });

  it('warns a user (event + notice) and rejects bad categories', async () => {
    const res = await send(owner.agent, 'post', '/moderation/warnings', {
      username: fan.name,
      category: 'harassment',
      reason: 'calm down'
    });
    assert.equal(res.status, 200);
    const w = await prisma.channelWarning.findFirst({ where: { userId: fan.id } });
    assert.equal(w?.category, 'harassment');
    assert.ok(
      (await eventsFor('warning', (e) => 'channelId' in e && e.channelId === owner.id)).length > 0
    );
    assert.equal((await notices(fan.id, 'CHAT_WARNING')).length, 1);
    assert.equal(
      (
        await send(owner.agent, 'post', '/moderation/warnings', {
          username: fan.name,
          category: 'x'
        })
      ).status,
      400
    );
  });

  it('lists held messages and approves or denies them', async () => {
    const ids = [crypto.randomUUID(), crypto.randomUUID()];
    for (const id of ids) {
      await prisma.chatMessage.create({
        data: {
          id,
          streamId,
          userId: fan.id,
          body: `held ${id}`,
          held: true,
          heldReason: 'Profanity'
        }
      });
    }
    const list = await mod.agent.get(`/moderation/held${ch}`);
    assert.deepEqual(
      list.body.data.messages.map((m: { id: string }) => m.id),
      ids
    );
    assert.equal(list.body.data.messages[0].streamTitle, 'cm live');
    assert.equal(
      (await send(mod.agent, 'post', `/moderation/held/${ids[0]}/approve${ch}`)).status,
      200
    );
    assert.equal(
      (await send(mod.agent, 'post', `/moderation/held/${ids[1]}/deny${ch}`)).status,
      200
    );
    assert.equal(
      (await send(mod.agent, 'post', `/moderation/held/${ids[1]}/approve${ch}`)).status,
      404,
      'already reviewed'
    );
    const rows = await prisma.chatMessage.findMany({ where: { id: { in: ids } } });
    const byId = new Map(rows.map((r) => [r.id, r]));
    assert.equal(byId.get(ids[0])!.held, false);
    assert.equal(byId.get(ids[0])!.deletedAt, null);
    assert.ok(byId.get(ids[1])!.deletedAt);
    const resolved = (await eventsFor(
      'held-resolved',
      (e) => e.type === 'held-resolved' && e.messageId === ids[1]
    )) as Extract<ChatBusEvent, { type: 'held-resolved' }>[];
    assert.ok(resolved.some((e) => e.messageId === ids[0] && e.approved));
    assert.ok(resolved.some((e) => e.messageId === ids[1] && !e.approved));
    assert.equal((await owner.agent.get('/moderation/overview')).body.data.pendingHeld, 0);
  });

  it('handles unban requests: only for bans, one at a time, cooldown after a denial', async () => {
    const appeal = (msg = 'I am sorry, it will not happen again.') =>
      send(troll.agent, 'post', `/moderation/appeals/${owner.name}`, { message: msg });
    assert.equal((await appeal()).status, 400, 'timeouts cannot be appealed');
    await send(owner.agent, 'post', '/moderation/bans', { username: troll.name, category: 'hate' });
    assert.equal((await appeal('short')).status, 400);
    assert.equal((await appeal()).status, 200);
    assert.equal((await appeal()).status, 409, 'already pending');
    assert.equal((await notices(owner.id, 'UNBAN_REQUEST')).length, 1);

    const pending = await mod.agent.get(`/moderation/unban-requests${ch}&status=pending`);
    const req = pending.body.data.requests[0];
    assert.equal(req.username, troll.name);
    assert.equal(req.ban.category, 'hate');
    const denied = await send(
      mod.agent,
      'post',
      `/moderation/unban-requests/${req.id}/resolve${ch}`,
      {
        approve: false,
        resolution: 'Not yet'
      }
    );
    assert.equal(denied.body.data.request.status, 'DENIED');
    assert.equal(denied.body.data.request.resolvedBy, mod.name);
    const [outcome] = await notices(troll.id, 'UNBAN_RESOLVED');
    assert.match(outcome.title!, /denied/);
    assert.equal((await appeal()).status, 429, 'cooldown');

    // A new ban (issued after the denial) can be appealed again.
    await prisma.channelBan.update({
      where: { channelId_userId: { channelId: owner.id, userId: troll.id } },
      data: { createdAt: new Date(Date.now() + 1000) }
    });
    assert.equal((await appeal()).status, 200);
    const again = (await owner.agent.get('/moderation/unban-requests?status=PENDING')).body.data
      .requests[0];
    const ok = await send(owner.agent, 'post', `/moderation/unban-requests/${again.id}/resolve`, {
      approve: true
    });
    assert.equal(ok.body.data.request.status, 'APPROVED');
    assert.equal(
      await prisma.channelBan.count({ where: { channelId: owner.id, userId: troll.id } }),
      0,
      'unbanned'
    );
  });

  it('builds a user card with history, counts and notes', async () => {
    await prisma.chatMessage.create({
      data: { id: crypto.randomUUID(), streamId, userId: troll.id, body: 'hello there' }
    });
    const added = await send(mod.agent, 'post', `/moderation/users/${troll.name}/notes${ch}`, {
      body: 'Repeat spammer, watch closely'
    });
    assert.equal(added.status, 200);
    const card = (await owner.agent.get(`/moderation/users/${troll.name}`)).body.data;
    assert.equal(card.username, troll.name);
    assert.equal(card.role, 'viewer');
    assert.equal(card.counts.timeouts, 1);
    assert.equal(card.counts.bans, 1);
    assert.ok(card.messageCount >= 1);
    assert.equal(card.recentMessages[0].body, 'hello there');
    assert.equal(card.notes[0].author, mod.name);
    assert.ok(card.history.some((h: { action: string }) => h.action === 'UNBAN_REQUEST_APPROVED'));

    const ownerNote = await send(owner.agent, 'post', `/moderation/users/${troll.name}/notes`, {
      body: 'owner note'
    });
    const ownerNoteId = ownerNote.body.data.notes[0].id;
    assert.equal(
      (await send(mod.agent, 'delete', `/moderation/notes/${ownerNoteId}${ch}`)).status,
      403,
      "moderators can't delete others' notes"
    );
    assert.equal(
      (await send(owner.agent, 'delete', `/moderation/notes/${ownerNoteId}`)).status,
      200
    );
    assert.equal((await owner.agent.get('/moderation/users/nobody_zz_999')).status, 404);
  });

  it('pages through the log', async () => {
    const first = (await owner.agent.get('/moderation/log?limit=3')).body.data;
    assert.equal(first.actions.length, 3);
    assert.ok(first.nextCursor);
    const second = (await owner.agent.get(`/moderation/log?limit=3&before=${first.nextCursor}`))
      .body.data;
    assert.ok(second.actions.length > 0);
    assert.ok(
      new Date(second.actions[0].createdAt) <= new Date(first.actions[2].createdAt),
      'older entries'
    );
    assert.equal((await owner.agent.get('/moderation/log?limit=500')).status, 400);
  });
});
