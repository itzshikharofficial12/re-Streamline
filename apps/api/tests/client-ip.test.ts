import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';

// Must be set before the app (and its config) is imported: this file runs in its own process.
process.env.TRUST_PROXY = 'false';

const ORIGIN = 'http://localhost:3000';
const login = (app: express.Application, xff?: string) => {
  const r = request(app)
    .post('/auth/login')
    .set('Origin', ORIGIN)
    .set('X-Requested-With', 'XMLHttpRequest');
  if (xff) r.set('X-Forwarded-For', xff);
  return r.send({ email: 'nobody-client-ip@example.com', password: 'WrongPassword123!' });
};

describe('client IP for rate limits (X-Forwarded-For spoofing)', () => {
  let app: express.Application;
  before(async () => {
    app = (await import('../src/app.js')).createApp();
  });

  it('does not let a client dodge the login limit with its own X-Forwarded-For', async () => {
    const codes: number[] = [];
    for (let i = 1; i <= 12; i++) codes.push((await login(app, `203.0.113.${i}`)).status);
    // 10 attempts allowed per client, then 429, whatever the header says.
    assert.deepEqual(codes.slice(0, 10), Array(10).fill(401));
    assert.deepEqual(codes.slice(10), [429, 429]);
  });

  it('behind a trusted proxy, limits the real client, not a value the client prepended', async () => {
    const { createRateLimiter } = await import('../src/middleware/rateLimit.js');
    const mini = express();
    mini.set('trust proxy', 'loopback'); // supertest connects from 127.0.0.1, like an edge proxy
    mini.get('/x', createRateLimiter({ windowMs: 60_000, max: 2 }), (_req, res) => {
      res.json({ ip: _req.ip });
    });
    // The proxy appends the real client; the left part is whatever the client sent.
    const hit = (spoof: string) =>
      request(mini).get('/x').set('X-Forwarded-For', `${spoof}, 198.51.100.7`);
    const a = await hit('10.1.1.1');
    assert.equal(a.status, 200);
    assert.equal(a.body.ip, '198.51.100.7');
    assert.equal((await hit('10.2.2.2')).status, 200);
    assert.equal((await hit('10.3.3.3')).status, 429, 'same real client despite new spoofs');
    // A different real client has its own budget.
    const other = await request(mini).get('/x').set('X-Forwarded-For', '198.51.100.8');
    assert.equal(other.status, 200);
  });

  it('parses TRUST_PROXY', async () => {
    const { config } = await import('../src/config/env.js');
    assert.equal(config.trustProxy, false);
  });
});
