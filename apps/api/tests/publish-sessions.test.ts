import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';
import { config } from '../src/config/env.js';
import { closeRedis } from '../src/lib/redis.js';
import { mediaMtx } from '../src/modules/media/mediamtx.client.js';
import { syncStreams } from '../src/modules/media/media.sync.js';

const ORIGIN = 'http://localhost:3000';
const SECRET = config.media.authSecret;

describe('Publish sessions (one publisher per broadcast) and audio-only detection', () => {
  const app = createApp();
  const name = `pubsess_${Date.now().toString().slice(-8)}`;
  const agent = request.agent(app);
  let streamId = '';
  let key = '';
  // Whether MediaMTX reports someone publishing on the path (stubbed; no real publisher here).
  let publishing = false;
  const realIsPublishing = mediaMtx.isPublishing.bind(mediaMtx);

  const post = (url: string, body?: object) =>
    agent.post(url).set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);
  const goLive = (body: object = {}) => post(`/streams/${streamId}/go-live`, body);
  const mediaAuth = (body: object) =>
    request(app)
      .post(`/internal/media/auth?secret=${SECRET}`)
      .send({ action: 'publish', path: `live/${name}`, ...body });
  const owner = async () =>
    (await prisma.stream.findUniqueOrThrow({ where: { id: streamId } })).publishSession;

  before(async () => {
    mediaMtx.isPublishing = async () => publishing;
    const res = await post('/auth/signup', {
      email: `${name}@streamline.live`,
      username: name,
      password: 'SuperSecurePassword123!'
    });
    assert.equal(res.status, 201);
    streamId = (await post('/streams', { title: 'Session test' })).body.data.stream.id;
    key = (await post('/stream-key/rotate')).body.data.key;
  });

  after(async () => {
    mediaMtx.isPublishing = realIsPublishing;
    await prisma.user.deleteMany({ where: { username: name } });
    await closeRedis();
  });

  it('gives the publishing tab a session it can resume (reconnect, page reload)', async () => {
    const first = await goLive();
    assert.equal(first.status, 200);
    const s1 = first.body.data.publish.session;
    assert.match(s1, /^[0-9a-f-]{36}$/);
    assert.equal(await owner(), s1);
    assert.equal((await mediaAuth({ token: first.body.data.publish.token })).status, 200);

    publishing = true;
    const again = await goLive({ resume: s1 });
    assert.equal(again.status, 200);
    assert.equal(again.body.data.publish.session, s1, 'same session');
    assert.equal((await mediaAuth({ token: again.body.data.publish.token })).status, 200);
  });

  it('asks a second tab to take over instead of silently kicking the first', async () => {
    const s1 = await owner();
    const second = await goLive();
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, 'PUBLISHING_ELSEWHERE');
    assert.equal(await owner(), s1, 'nothing changed');

    const taken = await goLive({ takeover: true });
    assert.equal(taken.status, 200);
    const s2 = taken.body.data.publish.session;
    assert.notEqual(s2, s1);
    assert.equal(await owner(), s2);
    assert.equal((await mediaAuth({ token: taken.body.data.publish.token })).status, 200);

    // The replaced tab can neither get a new token nor publish with its old one.
    const replaced = await goLive({ resume: s1 });
    assert.equal(replaced.status, 409);
    assert.equal(replaced.body.error.code, 'SESSION_REPLACED');

    // The owner's Studio sees which session owns the broadcast; nobody else does.
    const mine = (await agent.get(`/streams/${streamId}`)).body.data.stream;
    assert.equal(mine.publishSession, s2);
    const theirs = (await request(app).get(`/streams/${streamId}`)).body.data.stream;
    assert.equal('publishSession' in theirs, false);
  });

  it('a tab that lost its session starts a new one when nothing is publishing', async () => {
    publishing = false;
    const fresh = await goLive();
    assert.equal(fresh.status, 200);
    assert.notEqual(fresh.body.data.publish.session, null);
  });

  it('rejects a replaced tab’s old token at the media server', async () => {
    publishing = true;
    const a = (await goLive({ takeover: true })).body.data.publish;
    const b = (await goLive({ takeover: true })).body.data.publish;
    assert.equal((await mediaAuth({ token: a.token })).status, 401, 'old session refused');
    assert.equal((await mediaAuth({ token: b.token })).status, 200);
  });

  it('an encoder (stream key) cannot knock a live browser off, but owns an idle broadcast', async () => {
    publishing = true;
    assert.equal((await mediaAuth({ user: 'publisher', password: key })).status, 401);

    publishing = false;
    const browser = await owner();
    assert.equal((await mediaAuth({ user: 'publisher', password: key })).status, 200);
    assert.equal(await owner(), 'key');
    // The browser tab that owned it is told it was replaced.
    publishing = true;
    const resumed = await goLive({ resume: browser });
    assert.equal(resumed.body.error?.code, 'SESSION_REPLACED');
    // Arming for an encoder never conflicts and issues no browser session.
    const encoder = await goLive({ mode: 'encoder' });
    assert.equal(encoder.status, 200);
    assert.equal(encoder.body.data.publish.session, null);
  });

  it('ending the broadcast clears the session', async () => {
    const res = await post(`/streams/${streamId}/end`);
    assert.equal(res.status, 200);
    assert.equal(await owner(), null);
  });

  it('flags a live stream that receives audio only, and clears it when video arrives', async () => {
    publishing = false;
    await goLive();
    const path = (tracks: string[]) => [{ name: `live/${name}`, ready: true, tracks }];
    await syncStreams({ streamIds: [streamId], listPaths: async () => path(['Opus']) });
    let s = (await agent.get(`/streams/${streamId}`)).body.data.stream;
    assert.equal(s.status, 'LIVE');
    assert.equal(s.videoMissing, true);

    await syncStreams({ streamIds: [streamId], listPaths: async () => path(['Opus', 'H264']) });
    s = (await agent.get(`/streams/${streamId}`)).body.data.stream;
    assert.equal(s.videoMissing, false);
    await post(`/streams/${streamId}/end`);
  });
});
