import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { errorHandler, requestLogger } from '../src/middleware/observability.js';

describe('Observability: request ids, JSON errors', () => {
  const app = createApp();

  it('echoes a well-formed X-Request-Id and generates one otherwise', async () => {
    const mine = await request(app).get('/health').set('X-Request-Id', 'edge-1234abcd');
    assert.equal(mine.headers['x-request-id'], 'edge-1234abcd');
    const bad = await request(app).get('/health').set('X-Request-Id', 'x y <script>');
    assert.match(bad.headers['x-request-id'], /^[0-9a-f-]{36}$/);
    assert.equal(bad.headers['x-powered-by'], undefined);
  });

  it('answers unknown routes and malformed JSON with JSON errors', async () => {
    const nf = await request(app).get('/definitely-not-a-route');
    assert.equal(nf.status, 404);
    assert.equal(nf.body.error.code, 'NOT_FOUND');
    const bad = await request(app)
      .post('/auth/login')
      .set('Origin', 'http://localhost:3000')
      .set('X-Requested-With', 'XMLHttpRequest')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    assert.equal(bad.status, 400);
    assert.equal(bad.body.error.code, 'INVALID_JSON');
  });

  it('turns unexpected errors into a generic 500 carrying the request id', async () => {
    const mini = express();
    mini.use(requestLogger);
    mini.get('/boom', () => {
      throw new Error('secret internals');
    });
    mini.use(errorHandler);
    const res = await request(mini).get('/boom');
    assert.equal(res.status, 500);
    assert.equal(res.body.error.code, 'INTERNAL_ERROR');
    assert.ok(!JSON.stringify(res.body).includes('secret internals'));
    assert.equal(res.body.error.requestId, res.headers['x-request-id']);
  });
});
