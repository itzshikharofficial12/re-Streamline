import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { prisma } from '@streamline/database';
import { createApp } from '../src/app.js';
import { testOutbox } from '../src/lib/mailer.js';

const ORIGIN = 'http://localhost:3000';
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64'
);

describe('Accounts: verification, password reset, password change, sessions, profile', () => {
  const app = createApp();
  const sfx = Date.now().toString().slice(-8);
  const name = `ac_user_${sfx}`;
  const email = `${name}@streamline.live`;
  const agent = request.agent(app);
  const send = (
    a: request.Agent | ReturnType<typeof request>,
    method: 'post' | 'patch' | 'delete' | 'put',
    url: string,
    body?: object
  ) => {
    const req = (a as request.Agent)[method](url);
    return req.set('Origin', ORIGIN).set('X-Requested-With', 'XMLHttpRequest').send(body);
  };
  const lastToken = (to: string) => {
    const mail = [...testOutbox].reverse().find((m) => m.to === to);
    return /token=([A-Za-z0-9_-]+)/.exec(mail?.text ?? '')?.[1] ?? '';
  };

  before(async () => {
    const res = await send(agent, 'post', '/auth/signup', {
      email,
      username: name,
      password: 'SuperSecurePassword123!'
    });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.user.emailVerified, false);
  });
  after(async () => {
    await prisma.user.deleteMany({ where: { username: name } });
  });

  it('signup sends a verification email; the link verifies once', async () => {
    // The verification email is sent in the background: wait for it (up to 3 s).
    let token = lastToken(email);
    for (let i = 0; i < 60 && !token; i++) {
      await new Promise((r) => setTimeout(r, 50));
      token = lastToken(email);
    }
    assert.ok(token, 'verification mail sent');
    assert.equal((await send(request(app), 'post', '/auth/verify-email', { token })).status, 200);
    const reuse = await send(request(app), 'post', '/auth/verify-email', { token });
    assert.equal(reuse.status, 400);
    assert.equal(reuse.body.error.code, 'INVALID_TOKEN');
    assert.equal((await agent.get('/auth/me')).body.data.user.emailVerified, true);
  });

  it('forgot-password answers the same for unknown emails', async () => {
    const res = await send(request(app), 'post', '/auth/forgot-password', {
      email: 'nobody_here@streamline.live'
    });
    assert.equal(res.status, 200);
    await new Promise((r) => setTimeout(r, 100));
    // Other mail may arrive meanwhile (background sends); only this address matters.
    assert.equal(
      testOutbox.filter((m) => m.to === 'nobody_here@streamline.live').length,
      0,
      'no mail for unknown accounts'
    );
  });

  it('resets the password with the emailed link and revokes existing sessions', async () => {
    await send(request(app), 'post', '/auth/forgot-password', { email });
    const token = lastToken(email);
    assert.equal(
      (await send(request(app), 'post', '/auth/reset-password', { token, password: 'short' }))
        .status,
      400
    );
    assert.equal(
      (
        await send(request(app), 'post', '/auth/reset-password', {
          token,
          password: 'BrandNewPassword456!'
        })
      ).status,
      200
    );
    assert.equal((await send(agent, 'post', '/auth/refresh')).status, 401, 'old session revoked');
    assert.equal(
      (
        await send(request(app), 'post', '/auth/reset-password', {
          token,
          password: 'Another123456!'
        })
      ).status,
      400,
      'single use'
    );
    const login = await send(agent, 'post', '/auth/login', {
      email,
      password: 'BrandNewPassword456!'
    });
    assert.equal(login.status, 200);
  });

  it('changes the password (requires the current one) and keeps this browser signed in', async () => {
    const other = request.agent(app);
    await send(other, 'post', '/auth/login', { email, password: 'BrandNewPassword456!' });
    const wrong = await send(agent, 'post', '/auth/change-password', {
      currentPassword: 'nope',
      newPassword: 'AnotherOne789!'
    });
    assert.equal(wrong.body.error.code, 'WRONG_PASSWORD');
    const ok = await send(agent, 'post', '/auth/change-password', {
      currentPassword: 'BrandNewPassword456!',
      newPassword: 'AnotherOne789!'
    });
    assert.equal(ok.status, 200);
    assert.equal((await agent.get('/auth/me')).status, 200, 'this browser keeps a fresh session');
    assert.equal(
      (await send(other, 'post', '/auth/refresh')).status,
      401,
      'other device signed out'
    );
  });

  it('edits the profile and uploads/removes an avatar', async () => {
    const res = await send(agent, 'patch', '/account/profile', {
      displayName: ' Ada ',
      bio: 'Live coder'
    });
    assert.equal(res.body.data.user.displayName, 'Ada');
    assert.equal(res.body.data.user.bio, 'Live coder');
    assert.equal((await send(agent, 'patch', '/account/profile', {})).status, 400);
    const bad = await agent
      .put('/account/avatar')
      .set('Origin', ORIGIN)
      .set('X-Requested-With', 'x')
      .set('Content-Type', 'image/png')
      .send(Buffer.from('not an image'));
    assert.equal(bad.body.error.code, 'INVALID_IMAGE');
    const up = await agent
      .put('/account/avatar')
      .set('Origin', ORIGIN)
      .set('X-Requested-With', 'x')
      .set('Content-Type', 'image/png')
      .send(PNG);
    assert.equal(up.status, 200);
    assert.match(up.body.data.user.avatarUrl, /\/img\/avatars\/.+\.png$/);
    const channel = await request(app).get(`/users/${name}`);
    assert.equal(channel.body.data.displayName, 'Ada');
    assert.equal(channel.body.data.avatarUrl, up.body.data.user.avatarUrl);
    const removed = await send(agent, 'delete', '/account/avatar');
    assert.equal(removed.body.data.user.avatarUrl, null);
  });

  it('signs out of every device', async () => {
    const res = await send(agent, 'post', '/auth/logout-all');
    assert.ok(res.body.data.revoked >= 1);
    assert.equal((await agent.get('/auth/me')).status, 401);
  });

  it('suspended accounts cannot sign in', async () => {
    await prisma.user.update({ where: { username: name }, data: { suspendedAt: new Date() } });
    const res = await send(request(app), 'post', '/auth/login', {
      email,
      password: 'AnotherOne789!'
    });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, 'ACCOUNT_SUSPENDED');
    assert.ok('details' in res.body.error, 'statement of reasons after a correct password');
  });
});
